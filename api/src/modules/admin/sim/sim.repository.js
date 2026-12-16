// SQL queries for SIM cards. Only this layer talks to the database.
// A SIM's status is derived, never stored: blocked > in_use (in a current device) > in_stock.
// Its recharge state comes from recharge_expires_on (Trakway's recharge with the operator).
const db = require('../../../config/db');

const TODAY = "(NOW() AT TIME ZONE 'Asia/Kolkata')::DATE";
const EXPIRING_DAYS = 30;

const STATUS_SQL = `CASE WHEN s.is_blocked THEN 'blocked' WHEN cd.id IS NOT NULL THEN 'in_use' ELSE 'in_stock' END`;
const RECHARGE_SQL = `CASE
  WHEN s.recharge_expires_on IS NULL THEN 'not_recharged'
  WHEN s.recharge_expires_on < ${TODAY} THEN 'expired'
  WHEN s.recharge_expires_on - ${TODAY} <= ${EXPIRING_DAYS} THEN 'expiring'
  ELSE 'active' END`;

const COLUMNS = `s.id, s.sim_number, s.mobile_number, s.operator, s.purchased_on, s.batch, s.recharge_expires_on,
  s.is_blocked, s.blocked_reason, s.notes, s.created_at, s.updated_at, ua.name AS updated_by_name,
  ${STATUS_SQL} AS status, ${RECHARGE_SQL} AS recharge_status,
  CASE WHEN s.recharge_expires_on IS NULL THEN NULL ELSE s.recharge_expires_on - ${TODAY} END AS days_left,
  cd.id AS device_id, cd.imei, cd.order_id, CASE WHEN cd.id IS NULL THEN NULL ELSE 'ORD-' || LPAD(cd.order_id::TEXT, 6, '0') END AS order_no,
  cd.vehicle_number, cd.activated_on AS device_activated_on, cd.expires_on AS device_expires_on, u.name AS customer_name`;
// cd = the current (not freed) device holding the SIM, if any.
const FROM = `sims s
  LEFT JOIN order_devices cd ON cd.sim_id = s.id AND cd.released_at IS NULL
  LEFT JOIN orders o ON o.id = cd.order_id
  LEFT JOIN users u ON u.id = o.user_id
  LEFT JOIN admin_users ua ON ua.id = s.updated_by`;

// Filters: search (SIM / mobile no, operator, batch, IMEI, vehicle, ORD-…, customer), status, recharge, operator.
function buildFilters({ search, status, recharge, operator }) {
  const conditions = [];
  const params = [];
  const add = (sql, value) => {
    params.push(value);
    conditions.push(sql.replaceAll('?', `$${params.length}`));
  };
  if (status) add(`${STATUS_SQL} = ?`, status);
  if (recharge) add(`${RECHARGE_SQL} = ?`, recharge);
  if (operator) add('LOWER(s.operator) = LOWER(?)', operator);
  if (search) {
    const orderId = /^ord-?0*(\d+)$/i.exec(search);
    if (orderId) add('cd.order_id = ?', Number(orderId[1]));
    else {
      params.push(`%${search.replace(/[\s.-]/g, '')}%`, `%${search}%`);
      const compact = `$${params.length - 1}`;
      const text = `$${params.length}`;
      conditions.push(`(s.sim_number LIKE ${compact} OR s.mobile_number LIKE ${compact} OR cd.imei LIKE ${compact}
        OR cd.vehicle_number ILIKE ${compact} OR s.operator ILIKE ${text} OR s.batch ILIKE ${text} OR u.name ILIKE ${text})`);
    }
  }
  return { where: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '', params };
}

const SORTS = {
  newest: 's.created_at DESC, s.id DESC',
  recharge: 's.recharge_expires_on ASC NULLS FIRST, s.id',
  sim_number: 's.sim_number',
};

async function findAll(filters, { limit, offset }, sort = 'newest') {
  const { where, params } = buildFilters(filters);
  const [list, count] = await Promise.all([
    db.query(
      `SELECT ${COLUMNS} FROM ${FROM} ${where}
       ORDER BY ${SORTS[sort] || SORTS.newest}
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset],
    ),
    db.query(`SELECT COUNT(*) AS total FROM ${FROM} ${where}`, params),
  ]);
  return { items: list.rows, total: count.rows[0].total };
}

// Counts per status and per recharge state (blocked SIMs left out of the recharge counts), and the operators used.
async function summary() {
  const [status, recharge, operators] = await Promise.all([
    db.query(`SELECT ${STATUS_SQL} AS key, COUNT(*) AS total FROM ${FROM} GROUP BY 1`),
    db.query(`SELECT ${RECHARGE_SQL} AS key, COUNT(*) AS total FROM ${FROM} WHERE NOT s.is_blocked GROUP BY 1`),
    db.query('SELECT operator, COUNT(*) AS total FROM sims GROUP BY operator ORDER BY operator'),
  ]);
  return { status: status.rows, recharge: recharge.rows, operators: operators.rows };
}

async function findById(id, client = db) {
  const { rows } = await client.query(`SELECT ${COLUMNS} FROM ${FROM} WHERE s.id = $1`, [id]);
  return rows[0] || null;
}

async function findRecharges(simId) {
  const { rows } = await db.query(
    `SELECT r.id, r.months, r.recharged_on, r.old_expires_on, r.new_expires_on, r.amount, r.reference, r.note,
       a.name AS admin_name, r.created_at
     FROM sim_recharges r LEFT JOIN admin_users a ON a.id = r.admin_id
     WHERE r.sim_id = $1 ORDER BY r.created_at DESC, r.id DESC`,
    [simId],
  );
  return rows;
}

// Which devices the SIM has been in, newest first.
async function findAssignments(simId) {
  const { rows } = await db.query(
    `SELECT sa.id, sa.device_id, d.imei, d.order_id, 'ORD-' || LPAD(d.order_id::TEXT, 6, '0') AS order_no,
       d.vehicle_number, sa.assigned_at, sa.removed_at, sa.remove_reason, sa.note,
       ab.name AS assigned_by_name, rb.name AS removed_by_name
     FROM sim_assignments sa
     JOIN order_devices d ON d.id = sa.device_id
     LEFT JOIN admin_users ab ON ab.id = sa.assigned_by
     LEFT JOIN admin_users rb ON rb.id = sa.removed_by
     WHERE sa.sim_id = $1 ORDER BY sa.assigned_at DESC, sa.id DESC`,
    [simId],
  );
  return rows;
}

// SIMs by number, with the current device holding each (order detail SIM tab):
// [{ id, sim_number, is_blocked, device_id, imei, order_id, order_no }].
async function findByNumbers(numbers) {
  if (!numbers.length) return [];
  const { rows } = await db.query(
    `SELECT s.id, s.sim_number, s.is_blocked, cd.id AS device_id, cd.imei, cd.order_id,
       'ORD-' || LPAD(cd.order_id::TEXT, 6, '0') AS order_no
     FROM sims s LEFT JOIN order_devices cd ON cd.sim_id = s.id AND cd.released_at IS NULL
     WHERE s.sim_number = ANY($1::TEXT[])`,
    [numbers],
  );
  return rows;
}

// SIM / mobile numbers from the list that already exist: [{ sim_number, mobile_number }].
async function findExisting({ simNumbers = [], mobileNumbers = [] }, exceptId = 0) {
  const { rows } = await db.query(
    `SELECT sim_number, mobile_number FROM sims
     WHERE (sim_number = ANY($1::TEXT[]) OR mobile_number = ANY($2::TEXT[])) AND id <> $3`,
    [simNumbers, mobileNumbers, exceptId],
  );
  return rows;
}

async function insertMany(client, sims, adminId) {
  const ids = [];
  for (const sim of sims) {
    const { rows } = await client.query(
      `INSERT INTO sims (sim_number, mobile_number, operator, purchased_on, batch, recharge_expires_on, notes, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8) RETURNING id`,
      [sim.sim_number, sim.mobile_number || null, sim.operator, sim.purchased_on || null, sim.batch || null,
        sim.recharge_expires_on || null, sim.notes || null, adminId || null],
    );
    ids.push(rows[0].id);
  }
  return ids;
}

const UPDATABLE = ['sim_number', 'mobile_number', 'operator', 'purchased_on', 'batch', 'notes', 'recharge_expires_on',
  'is_blocked', 'blocked_reason'];

async function update(client, id, data, adminId) {
  const fields = UPDATABLE.filter((key) => data[key] !== undefined);
  if (!fields.length) return;
  const sets = fields.map((key, i) => `${key} = $${i + 1}`);
  const params = [...fields.map((key) => data[key]), adminId || null, id];
  await client.query(
    `UPDATE sims SET ${[...sets, `updated_by = $${params.length - 1}`].join(', ')}, updated_at = NOW()
     WHERE id = $${params.length}`,
    params,
  );
}

// Locks SIM rows for a recharge / block: [{ id, sim_number, recharge_expires_on, is_blocked, in_use, today }].
async function lockMany(client, ids) {
  const { rows } = await client.query(
    `SELECT s.id, s.sim_number, s.recharge_expires_on, s.is_blocked,
       EXISTS (SELECT 1 FROM order_devices cd WHERE cd.sim_id = s.id AND cd.released_at IS NULL) AS in_use,
       ${TODAY} AS today
     FROM sims s WHERE s.id = ANY($1::BIGINT[]) ORDER BY s.id FOR UPDATE`,
    [ids],
  );
  return rows;
}

async function addRecharge(client, { simId, months, rechargedOn, oldExpiresOn, newExpiresOn, amount, reference, note, adminId }) {
  await client.query(
    `INSERT INTO sim_recharges (sim_id, months, recharged_on, old_expires_on, new_expires_on, amount, reference, note, admin_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [simId, months, rechargedOn, oldExpiresOn || null, newExpiresOn, amount ?? null, reference || null, note || null, adminId || null],
  );
}

// Assignment history. The device row's sim_id is the current SIM; these rows record every put-in / take-out.
async function openAssignment(client, simId, deviceId, adminId) {
  await client.query(
    'INSERT INTO sim_assignments (sim_id, device_id, assigned_by) VALUES ($1, $2, $3)',
    [simId, deviceId, adminId || null],
  );
}

async function closeAssignment(client, deviceId, reason, adminId) {
  await client.query(
    `UPDATE sim_assignments SET removed_at = NOW(), remove_reason = $2, removed_by = $3
     WHERE device_id = $1 AND removed_at IS NULL`,
    [deviceId, reason, adminId || null],
  );
}

// A SIM that was never in a device can be deleted (e.g. added by mistake); its recharges go with it.
async function remove(id) {
  const { rowCount } = await db.query(
    `DELETE FROM sims s WHERE s.id = $1
       AND NOT EXISTS (SELECT 1 FROM order_devices d WHERE d.sim_id = s.id)
       AND NOT EXISTS (SELECT 1 FROM sim_assignments sa WHERE sa.sim_id = s.id)`,
    [id],
  );
  return rowCount > 0;
}

module.exports = {
  EXPIRING_DAYS, findAll, summary, findById, findRecharges, findAssignments, findByNumbers, findExisting, insertMany,
  update, lockMany, addRecharge, openAssignment, closeAssignment, remove,
};
