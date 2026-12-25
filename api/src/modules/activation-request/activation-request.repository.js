// SQL for activation requests from the tracking platform (migration 048). Shared by the webhook, the admin
// API, device activation and the platform confirmation job. Only this layer talks to the database.
const db = require('../../config/db');

const ORDER_NO = "'ORD-' || LPAD(o.id::TEXT, 6, '0')";

// The current (not released) device with this IMEI, with what the checks compare against.
async function findDeviceForCheck(imei, client = db) {
  const { rows } = await client.query(
    `SELECT d.id, d.order_id, ${ORDER_NO} AS order_no, o.status AS order_status, d.activated_on, d.is_active,
       u.tracking_login, u.platform_user_id
     FROM order_devices d JOIN orders o ON o.id = d.order_id JOIN users u ON u.id = o.user_id
     WHERE d.imei = $1 AND d.released_at IS NULL`,
    [imei],
  );
  return rows[0] || null;
}

// Saves a request once per event_id. Returns the new id, or null when this event was saved before.
async function insert(request, client = db) {
  const { rows } = await client.query(
    `INSERT INTO device_activation_requests
       (event_id, event, imei, order_ref, platform_user_id, login_account, vehicle_number,
        platform_activated_at, occurred_at, payload, order_device_id, problems)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     ON CONFLICT (event_id) DO NOTHING
     RETURNING id`,
    [request.event_id, request.event, request.imei, request.order_ref, request.platform_user_id, request.login_account,
      request.vehicle_number, request.platform_activated_at, request.occurred_at, JSON.stringify(request.payload),
      request.order_device_id, JSON.stringify(request.problems)],
  );
  return rows[0]?.id ?? null;
}

const COLUMNS = `r.id, r.event_id, r.event, r.imei, r.order_ref, r.platform_user_id, r.login_account, r.vehicle_number,
  r.platform_activated_at, r.occurred_at, r.order_device_id, r.problems, r.status, r.received_at,
  r.reviewed_at, r.review_note, ra.name AS reviewed_by_name,
  r.platform_confirm_needed, r.platform_confirmed_at, r.platform_confirm_error,
  d.order_id, ${ORDER_NO} AS order_no, d.activated_on AS device_activated_on, u.name AS customer_name`;
const FROM = `device_activation_requests r
  LEFT JOIN order_devices d ON d.id = r.order_device_id
  LEFT JOIN orders o ON o.id = d.order_id
  LEFT JOIN users u ON u.id = o.user_id
  LEFT JOIN admin_users ra ON ra.id = r.reviewed_by`;

function buildFilters({ status, search }) {
  const conditions = [];
  const params = [];
  if (status) {
    params.push(status);
    conditions.push(`r.status = $${params.length}`);
  }
  if (search) {
    params.push(`%${search.replace(/[\s-]/g, '')}%`, `%${search}%`);
    conditions.push(`(r.imei LIKE $${params.length - 1} OR r.order_ref ILIKE $${params.length} OR r.vehicle_number ILIKE $${params.length - 1}
      OR u.name ILIKE $${params.length})`);
  }
  return { where: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '', params };
}

async function findAll(filters, { limit, offset }) {
  const { where, params } = buildFilters(filters);
  const [list, count] = await Promise.all([
    db.query(
      `SELECT ${COLUMNS} FROM ${FROM} ${where} ORDER BY r.id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset],
    ),
    db.query(`SELECT COUNT(*) AS total FROM ${FROM} ${where}`, params),
  ]);
  return { items: list.rows, total: count.rows[0].total };
}

async function findById(id, client = db) {
  const { rows } = await client.query(`SELECT ${COLUMNS}, r.payload FROM ${FROM} WHERE r.id = $1`, [id]);
  return rows[0] || null;
}

async function countByStatus() {
  const { rows } = await db.query('SELECT status, COUNT(*) AS total FROM device_activation_requests GROUP BY status');
  return rows;
}

// Polling feed for admin notifications: pending requests newer than afterId (newest first) + the latest id.
async function findNewerPending(afterId, limit) {
  const { rows } = await db.query(
    `SELECT ${COLUMNS} FROM ${FROM} WHERE r.status = 'pending' AND r.id > $1 ORDER BY r.id DESC LIMIT $2`,
    [afterId, limit],
  );
  return rows;
}

async function latestId() {
  const { rows } = await db.query('SELECT COALESCE(MAX(id), 0)::BIGINT AS id FROM device_activation_requests');
  return Number(rows[0].id);
}

async function lockPending(id, client) {
  const { rows } = await client.query(
    "SELECT id, status FROM device_activation_requests WHERE id = $1 FOR UPDATE",
    [id],
  );
  return rows[0] || null;
}

async function reject(id, adminId, reason, client) {
  await client.query(
    `UPDATE device_activation_requests SET status = 'rejected', reviewed_by = $2, reviewed_at = NOW(), review_note = $3
     WHERE id = $1`,
    [id, adminId, reason],
  );
}

// The admin activated this device: its pending requests are done; the platform is told (when enabled).
// Returns the ids of the requests marked.
async function markActivatedForDevice(deviceId, adminId, client, { confirm }) {
  const { rows } = await client.query(
    `UPDATE device_activation_requests SET status = 'activated', reviewed_by = $2, reviewed_at = NOW(),
       platform_confirm_needed = $3
     WHERE order_device_id = $1 AND status = 'pending'
     RETURNING id`,
    [deviceId, adminId, confirm],
  );
  return rows.map((r) => r.id);
}

// ---- telling the platform (tracking-platform.service confirmActivation) ----

async function findForConfirm(id) {
  const { rows } = await db.query(
    `SELECT r.id, r.event_id, r.imei, r.status, r.platform_confirm_needed,
       d.vehicle_number, d.activated_on, d.expires_on, d.plan_months, ${ORDER_NO} AS order_no
     FROM device_activation_requests r
     JOIN order_devices d ON d.id = r.order_device_id
     JOIN orders o ON o.id = d.order_id
     WHERE r.id = $1`,
    [id],
  );
  return rows[0] || null;
}

async function markConfirmed(id) {
  await db.query(
    `UPDATE device_activation_requests SET platform_confirm_needed = FALSE, platform_confirmed_at = NOW(),
       platform_confirm_attempted_at = NOW(), platform_confirm_error = NULL WHERE id = $1`,
    [id],
  );
}

async function markConfirmFailed(id, error) {
  await db.query(
    'UPDATE device_activation_requests SET platform_confirm_attempted_at = NOW(), platform_confirm_error = $2 WHERE id = $1',
    [id, String(error).slice(0, 500)],
  );
}

async function findDueConfirms(minutes, limit) {
  const { rows } = await db.query(
    `SELECT id FROM device_activation_requests
     WHERE platform_confirm_needed
       AND (platform_confirm_attempted_at IS NULL OR platform_confirm_attempted_at < NOW() - make_interval(mins => $1))
     ORDER BY platform_confirm_attempted_at NULLS FIRST LIMIT $2`,
    [minutes, limit],
  );
  return rows.map((r) => r.id);
}

module.exports = {
  findDeviceForCheck,
  insert,
  findAll,
  findById,
  countByStatus,
  findNewerPending,
  latestId,
  lockPending,
  reject,
  markActivatedForDevice,
  findForConfirm,
  markConfirmed,
  markConfirmFailed,
  findDueConfirms,
};
