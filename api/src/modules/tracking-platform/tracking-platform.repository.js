// SQL for syncing website customers to the tracking platform. Only this layer talks to the database.
const db = require('../../config/db');

// Saves the encrypted password. An account already on the platform is marked for a password update.
async function savePassword(userId, encrypted, client = db.pool) {
  await client.query(
    `UPDATE users SET platform_password_enc = $1,
       platform_sync_needed = platform_sync_needed OR platform_synced_at IS NOT NULL
     WHERE id = $2`,
    [encrypted, userId],
  );
}

async function hasPassword(userId) {
  const { rows } = await db.query('SELECT platform_password_enc IS NOT NULL AS has FROM users WHERE id = $1', [userId]);
  return Boolean(rows[0]?.has);
}

// Account is ready (email verified): it still has to be created on the platform.
async function markAccountReady(userId) {
  await db.query(
    'UPDATE users SET platform_sync_needed = TRUE WHERE id = $1 AND platform_synced_at IS NULL',
    [userId],
  );
}

async function findForSync(userId) {
  const { rows } = await db.query(
    `SELECT id, tracking_login, name, email, phone, platform_password_enc, platform_synced_at, platform_sync_needed,
       platform_user_id
     FROM users WHERE id = $1`,
    [userId],
  );
  return rows[0] || null;
}

// Success. Only clears the flag if the password did not change while the request was running.
// platformUserId = the platform's user id from its reply (null keeps the saved one).
async function markSynced(userId, sentEncrypted, platformUserId = null) {
  await db.query(
    `UPDATE users SET platform_synced_at = COALESCE(platform_synced_at, NOW()), platform_sync_attempted_at = NOW(),
       platform_sync_error = NULL,
       platform_sync_needed = platform_password_enc IS DISTINCT FROM $2,
       platform_user_id = COALESCE($3, platform_user_id)
     WHERE id = $1`,
    [userId, sentEncrypted, platformUserId],
  );
}

async function markFailed(userId, error) {
  await db.query(
    'UPDATE users SET platform_sync_attempted_at = NOW(), platform_sync_error = $2 WHERE id = $1',
    [userId, String(error).slice(0, 500)],
  );
}

// Accounts waiting to be sent, not tried in the last `minutes`.
async function findDue(minutes, limit) {
  const { rows } = await db.query(
    `SELECT id FROM users
     WHERE platform_sync_needed AND platform_password_enc IS NOT NULL
       AND (platform_sync_attempted_at IS NULL OR platform_sync_attempted_at < NOW() - make_interval(mins => $1))
     ORDER BY platform_sync_attempted_at NULLS FIRST LIMIT $2`,
    [minutes, limit],
  );
  return rows.map((r) => r.id);
}

// ---- order provisioning ----

const ORDER_NO = "'ORD-' || LPAD(o.id::TEXT, 6, '0')";

// Delivered: the order still has to be provisioned (once; a later delivery never resends it).
async function markOrderDelivered(orderId) {
  await db.query(
    `UPDATE orders SET platform_provision_needed = TRUE
     WHERE id = $1 AND status = 'delivered' AND platform_provisioned_at IS NULL`,
    [orderId],
  );
}

async function findOrderForProvision(orderId) {
  const { rows } = await db.query(
    `SELECT o.id, ${ORDER_NO} AS order_no, o.status, o.platform_provision_needed,
       u.id AS user_id, u.tracking_login, u.name AS user_name, u.phone
     FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = $1`,
    [orderId],
  );
  return rows[0] || null;
}

// The order's current tracking devices (accessory lines and released IMEIs left out), with the platform model code
// of the product's device model (null = product has no device model).
async function findOrderDevices(orderId) {
  const { rows } = await db.query(
    `SELECT d.imei, dm.model_code, oi.product_name
     FROM order_devices d
     JOIN order_items oi ON oi.id = d.order_item_id
     LEFT JOIN products p ON p.id = oi.product_id
     LEFT JOIN device_models dm ON dm.id = p.device_model_id
     WHERE d.order_id = $1 AND d.released_at IS NULL AND oi.is_device
     ORDER BY d.id`,
    [orderId],
  );
  return rows;
}

async function markOrderProvisioned(orderId, response) {
  await db.query(
    `UPDATE orders SET platform_provision_needed = FALSE, platform_provisioned_at = NOW(),
       platform_provision_attempted_at = NOW(), platform_provision_error = NULL, platform_provision_response = $2
     WHERE id = $1`,
    [orderId, response === undefined ? null : JSON.stringify(response)],
  );
}

// stop = nothing to send (e.g. no devices): no retries.
async function markOrderFailed(orderId, error, { stop = false } = {}) {
  await db.query(
    `UPDATE orders SET platform_provision_attempted_at = NOW(), platform_provision_error = $2,
       platform_provision_needed = platform_provision_needed AND NOT $3
     WHERE id = $1`,
    [orderId, String(error).slice(0, 500), stop],
  );
}

async function findDueOrders(minutes, limit) {
  const { rows } = await db.query(
    `SELECT id FROM orders
     WHERE platform_provision_needed
       AND (platform_provision_attempted_at IS NULL OR platform_provision_attempted_at < NOW() - make_interval(mins => $1))
     ORDER BY platform_provision_attempted_at NULLS FIRST LIMIT $2`,
    [minutes, limit],
  );
  return rows.map((r) => r.id);
}

module.exports = {
  savePassword, hasPassword, markAccountReady, findForSync, markSynced, markFailed, findDue,
  markOrderDelivered, findOrderForProvision, findOrderDevices, markOrderProvisioned, markOrderFailed, findDueOrders,
};
