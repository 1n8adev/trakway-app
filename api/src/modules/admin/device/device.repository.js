// SQL queries for order devices (IMEIs). Only this layer talks to the database.
// A freed IMEI (order cancelled / returned) keeps its row with released_at set, so its history stays;
// "current" rows are the ones with released_at IS NULL (one per IMEI, partial unique index).
const db = require('../../../config/db');

// "Today" for plan dates is India time.
const TODAY = "(NOW() AT TIME ZONE 'Asia/Kolkata')::DATE";
const EXPIRING_DAYS = 30;

// Exclusive statuses: released > deactivated (switched off) > not_activated > expired > expiring (≤ 30 days) > active.
const STATUS_SQL = `CASE
  WHEN d.released_at IS NOT NULL THEN 'released'
  WHEN NOT d.is_active THEN 'deactivated'
  WHEN d.activated_on IS NULL THEN 'not_activated'
  WHEN d.expires_on < ${TODAY} THEN 'expired'
  WHEN d.expires_on - ${TODAY} <= ${EXPIRING_DAYS} THEN 'expiring'
  ELSE 'active' END`;

const ORDER_NO = "'ORD-' || LPAD(o.id::TEXT, 6, '0')";
// The device's current SIM (sims row via d.sim_id): number, operator and Trakway's recharge validity.
const SIM_COLUMNS = `d.sim_id, s.sim_number, s.mobile_number AS sim_mobile_number, s.operator AS sim_operator,
  s.recharge_expires_on AS sim_recharge_expires_on,
  CASE WHEN s.recharge_expires_on IS NULL THEN NULL ELSE s.recharge_expires_on - ${TODAY} END AS sim_days_left`;
const COLUMNS = `d.id, d.imei, ${SIM_COLUMNS}, d.plan_months, d.vehicle_number, d.activated_on, d.expires_on, d.is_active, d.notes,
  ${STATUS_SQL} AS status, CASE WHEN d.expires_on IS NULL OR d.released_at IS NOT NULL THEN NULL ELSE d.expires_on - ${TODAY} END AS days_left,
  d.released_at, d.release_reason,
  d.order_id, ${ORDER_NO} AS order_no, o.status AS order_status, o.return_status AS order_return_status, o.created_at AS ordered_at,
  d.order_item_id, oi.product_id, oi.product_name, oi.variant_label, oi.image,
  o.user_id AS customer_id, u.name AS customer_name, u.email AS customer_email, u.phone AS customer_phone,
  o.ship_name, o.ship_phone, o.ship_city,
  d.created_at, d.updated_at, ua.name AS updated_by_name,
  (SELECT json_build_object('id', r.id, 'received_at', r.received_at, 'vehicle_number', r.vehicle_number,
       'problems', r.problems, 'count', COUNT(*) OVER ())
     FROM device_activation_requests r WHERE r.order_device_id = d.id AND r.status = 'pending'
     ORDER BY r.id DESC LIMIT 1) AS activation_request`;
// activation_request: newest pending request from the tracking platform (Devices page "Customer request" column).
const FROM = `order_devices d
  JOIN orders o ON o.id = d.order_id
  JOIN order_items oi ON oi.id = d.order_item_id
  JOIN users u ON u.id = o.user_id
  LEFT JOIN sims s ON s.id = d.sim_id
  LEFT JOIN admin_users ua ON ua.id = d.updated_by`;

// Filters: search (IMEI, SIM / mobile no, vehicle no, order no "ORD-000012", customer / delivery name, phone, email), status, productId.
// Without a status only current devices are listed; status 'released' lists freed ones.
function buildFilters({ search, status, productId, requested }) {
  const conditions = [];
  const params = [];
  const add = (sql, value) => {
    params.push(value);
    conditions.push(sql.replaceAll('?', `$${params.length}`));
  };
  if (status) add(`${STATUS_SQL} = ?`, status);
  else conditions.push('d.released_at IS NULL');
  if (productId) add('oi.product_id = ?', productId);
  // Only devices with a pending activation request from the tracking platform.
  if (requested) {
    conditions.push("EXISTS (SELECT 1 FROM device_activation_requests r WHERE r.order_device_id = d.id AND r.status = 'pending')");
  }
  if (search) {
    const orderId = /^ord-?0*(\d+)$/i.exec(search);
    if (orderId) add('d.order_id = ?', Number(orderId[1]));
    else {
      // IMEI / SIM / vehicle numbers are stored without spaces, so match them against the compacted search too.
      params.push(`%${search.replace(/[\s.-]/g, '')}%`, `%${search}%`);
      const compact = `$${params.length - 1}`;
      const text = `$${params.length}`;
      conditions.push(`(d.imei LIKE ${compact} OR s.sim_number LIKE ${compact} OR s.mobile_number LIKE ${compact} OR d.vehicle_number ILIKE ${compact}
        OR u.name ILIKE ${text} OR u.email ILIKE ${text} OR u.phone ILIKE ${text}
        OR o.ship_name ILIKE ${text} OR o.ship_phone ILIKE ${text})`);
    }
  }
  return { where: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '', params };
}

const SORTS = {
  newest: 'd.created_at DESC, d.id DESC',
  expiry: 'd.expires_on ASC NULLS LAST, d.id DESC',
  activated: 'd.activated_on DESC NULLS LAST, d.id DESC',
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

async function countByStatus() {
  const { rows } = await db.query(`SELECT ${STATUS_SQL} AS status, COUNT(*) AS total FROM order_devices d GROUP BY 1`);
  return rows;
}

async function findById(id, client = db) {
  const { rows } = await client.query(`SELECT ${COLUMNS} FROM ${FROM} WHERE d.id = $1`, [id]);
  return rows[0] || null;
}

async function findEvents(deviceId) {
  const { rows } = await db.query(
    `SELECT e.id, e.event, e.vehicle_number, e.old_expires_on, e.new_expires_on, e.note,
       a.name AS admin_name, e.created_at
     FROM order_device_events e LEFT JOIN admin_users a ON a.id = e.admin_id
     WHERE e.device_id = $1 ORDER BY e.created_at DESC, e.id DESC`,
    [deviceId],
  );
  return rows;
}

// Every other record of the same IMEI (earlier sales that were cancelled / returned, or the current one).
async function findOtherRecords(imei, exceptId) {
  const { rows } = await db.query(
    `SELECT d.id, d.order_id, 'ORD-' || LPAD(d.order_id::TEXT, 6, '0') AS order_no, d.vehicle_number,
       d.activated_on, d.released_at, d.release_reason, d.created_at
     FROM order_devices d WHERE d.imei = $1 AND d.id <> $2 ORDER BY d.created_at DESC`,
    [imei, exceptId],
  );
  return rows;
}

// Devices of one order (order detail page). Current ones, plus released ones for the record.
async function findByOrder(orderId, client = db) {
  const { rows } = await client.query(
    `SELECT d.id, d.order_item_id, d.imei, ${SIM_COLUMNS}, d.plan_months, d.vehicle_number,
       d.activated_on, d.expires_on, d.is_active, ${STATUS_SQL} AS status, d.released_at, d.release_reason
     FROM order_devices d LEFT JOIN sims s ON s.id = d.sim_id
     WHERE d.order_id = $1 ORDER BY d.order_item_id, d.id`,
    [orderId],
  );
  return rows;
}

// Locks the order's current device rows while they are replaced.
async function lockByOrder(client, orderId) {
  const { rows } = await client.query(
    `SELECT d.id, d.order_item_id, d.imei, d.sim_id, s.sim_number, d.plan_months, d.vehicle_number, d.activated_on, d.expires_on
     FROM order_devices d LEFT JOIN sims s ON s.id = d.sim_id
     WHERE d.order_id = $1 AND d.released_at IS NULL ORDER BY d.id FOR UPDATE OF d`,
    [orderId],
  );
  return rows;
}

// IMEIs from `imeis` currently on a different order: [{ imei, order_no }].
async function findTakenImeis(imeis, orderId) {
  if (!imeis.length) return [];
  const { rows } = await db.query(
    `SELECT imei, 'ORD-' || LPAD(order_id::TEXT, 6, '0') AS order_no
     FROM order_devices WHERE imei = ANY($1::TEXT[]) AND order_id <> $2 AND released_at IS NULL`,
    [imeis, orderId],
  );
  return rows;
}

// Current IMEIs per order line, and how many of them have a SIM: [{ order_item_id, total, with_sim }].
async function countCurrentByItem(orderId) {
  const { rows } = await db.query(
    `SELECT order_item_id, COUNT(*) AS total, COUNT(sim_id) AS with_sim FROM order_devices
     WHERE order_id = $1 AND released_at IS NULL GROUP BY order_item_id`,
    [orderId],
  );
  return rows;
}

// From the order line's variant label snapshot ("Airtel + 2 Years"), i.e. what the customer bought — the
// combination itself may have been edited or deleted since. "N Year(s)" → N × 12 months, "N Month(s)" → N.
const PLAN_PART = `'^\\s*(\\d+)\\s*(years?|months?)\\s*$'`;
const LINE_PLAN_MONTHS = `(SELECT MAX(substring(LOWER(part) FROM ${PLAN_PART})::INT
    * CASE WHEN LOWER(part) ~ '^\\s*\\d+\\s*years?\\s*$' THEN 12 ELSE 1 END)
  FROM order_items oi CROSS JOIN LATERAL unnest(string_to_array(oi.variant_label, '+')) AS part
  WHERE oi.id = $2 AND LOWER(part) ~ ${PLAN_PART})`;

// New IMEI on an order line; its plan starts from the line's combination (12 months if none).
async function insert(client, { orderId, orderItemId, imei, adminId }) {
  await client.query(
    `INSERT INTO order_devices (order_id, order_item_id, imei, created_by, updated_by, plan_months)
     VALUES ($1, $2, $3, $4, $4, CASE WHEN ${LINE_PLAN_MONTHS} BETWEEN 1 AND 60 THEN ${LINE_PLAN_MONTHS} ELSE 12 END)`,
    [orderId, orderItemId, imei, adminId || null],
  );
}

// Typo corrections on the order page: these never had a life of their own, so they are deleted.
async function removeByIds(client, ids) {
  if (ids.length) await client.query('DELETE FROM order_devices WHERE id = ANY($1::BIGINT[])', [ids]);
}

async function lock(client, id) {
  const { rows } = await client.query(
    `SELECT d.id, d.vehicle_number, d.activated_on, d.expires_on, d.is_active, d.released_at,
       d.sim_id, d.plan_months, o.status AS order_status, ${TODAY} AS today
     FROM order_devices d JOIN orders o ON o.id = d.order_id WHERE d.id = $1 FOR UPDATE OF d`,
    [id],
  );
  return rows[0] || null;
}

async function addEvent(client, deviceId, { event, vehicleNumber, oldExpiresOn, newExpiresOn, note, adminId }) {
  await client.query(
    `INSERT INTO order_device_events (device_id, event, vehicle_number, old_expires_on, new_expires_on, note, admin_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [deviceId, event, vehicleNumber || null, oldExpiresOn || null, newExpiresOn || null, note || null, adminId || null],
  );
}

// Frees the order's current devices (all, or only the never-activated ones): marks them released and
// switched off, adds a 'released' event to each. Returns the freed IMEIs.
async function release(client, orderId, { reason, onlyUnactivated = false, adminId = null }) {
  const { rows } = await client.query(
    `UPDATE order_devices SET released_at = NOW(), release_reason = $2, is_active = FALSE,
       updated_by = COALESCE($3, updated_by), updated_at = NOW()
     WHERE order_id = $1 AND released_at IS NULL ${onlyUnactivated ? 'AND activated_on IS NULL' : ''}
     RETURNING id, imei, vehicle_number`,
    [orderId, reason, adminId],
  );
  // Their SIMs go back to stock (the device row keeps sim_id for the record).
  if (rows.length) {
    await client.query(
      `UPDATE sim_assignments SET removed_at = NOW(), remove_reason = 'released', removed_by = $2
       WHERE device_id = ANY($1::BIGINT[]) AND removed_at IS NULL`,
      [rows.map((r) => r.id), adminId],
    );
  }
  const note = reason === 'returned' ? 'Order returned — device received back, IMEI freed' : 'Order cancelled — IMEI freed';
  for (const row of rows) {
    await addEvent(client, row.id, { event: 'released', vehicleNumber: row.vehicle_number, note, adminId });
  }
  return rows.map((r) => r.imei);
}

// Appends a line to the order's admin notes.
async function appendOrderNote(client, orderId, note) {
  await client.query(
    `UPDATE orders SET admin_notes = CASE WHEN COALESCE(admin_notes, '') = '' THEN $2
       ELSE admin_notes || CHR(10) || $2 END, updated_at = NOW()
     WHERE id = $1`,
    [orderId, note],
  );
}

// After a cancel: frees the IMEIs that were never activated (activated ones stay for the admin to decide).
async function releaseUnactivated(orderId) {
  return db.withTransaction(async (client) => {
    const imeis = await release(client, orderId, { reason: 'cancelled', onlyUnactivated: true });
    if (imeis.length) await appendOrderNote(client, orderId, `IMEIs freed when the order was cancelled: ${imeis.join(', ')}`);
    return imeis;
  });
}

const UPDATABLE = ['vehicle_number', 'activated_on', 'expires_on', 'is_active', 'notes', 'sim_id', 'plan_months'];

async function update(client, id, data, adminId) {
  const fields = UPDATABLE.filter((key) => data[key] !== undefined);
  const sets = fields.map((key, i) => `${key} = $${i + 1}`);
  const params = [...fields.map((key) => data[key]), adminId || null, id];
  await client.query(
    `UPDATE order_devices SET ${[...sets, `updated_by = $${params.length - 1}`].join(', ')}, updated_at = NOW()
     WHERE id = $${params.length}`,
    params,
  );
}

module.exports = {
  EXPIRING_DAYS, findAll, countByStatus, findById, findEvents, findOtherRecords, findByOrder, lockByOrder,
  findTakenImeis, countCurrentByItem, insert, removeByIds, lock, release, appendOrderNote, releaseUnactivated,
  update, addEvent,
};
