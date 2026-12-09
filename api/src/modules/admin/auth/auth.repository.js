// SQL queries for admin auth. Only this layer talks to the database.
const db = require('../../../config/db');

async function findByEmail(email) {
  const { rows } = await db.query(
    `SELECT id, name, email, password_hash, is_active, token_version, failed_login_count, locked_until,
       locked_until > NOW() AS is_locked
     FROM admin_users
     WHERE LOWER(email) = LOWER($1)`,
    [email],
  );
  return rows[0] || null;
}

async function findById(id) {
  const { rows } = await db.query(
    `SELECT id, name, email, password_hash, is_active, token_version, last_login_at, password_changed_at, created_at
     FROM admin_users
     WHERE id = $1`,
    [id],
  );
  return rows[0] || null;
}

// Successful sign-in: clears the failed-attempt counter.
async function recordLogin(id) {
  await db.query(
    'UPDATE admin_users SET last_login_at = NOW(), failed_login_count = 0, locked_until = NULL WHERE id = $1',
    [id],
  );
}

// Wrong password: counts it; the `maxAttempts`-th in a row locks the account for `lockMinutes`.
async function recordFailedLogin(id, maxAttempts, lockMinutes) {
  const { rows } = await db.query(
    `UPDATE admin_users SET
       failed_login_count = CASE WHEN failed_login_count + 1 >= $2 THEN 0 ELSE failed_login_count + 1 END,
       locked_until = CASE WHEN failed_login_count + 1 >= $2 THEN NOW() + ($3 || ' minutes')::INTERVAL ELSE locked_until END
     WHERE id = $1
     RETURNING locked_until > NOW() AS is_locked`,
    [id, maxAttempts, String(lockMinutes)],
  );
  return rows[0]?.is_locked || false;
}

// New password: older tokens stop working (token_version). Returns the new version.
async function updatePassword(id, passwordHash) {
  const { rows } = await db.query(
    `UPDATE admin_users SET password_hash = $2, token_version = token_version + 1, password_changed_at = NOW(),
       failed_login_count = 0, locked_until = NULL, updated_at = NOW()
     WHERE id = $1 RETURNING token_version`,
    [id, passwordHash],
  );
  return rows[0].token_version;
}

module.exports = { findByEmail, findById, recordLogin, recordFailedLogin, updatePassword };
