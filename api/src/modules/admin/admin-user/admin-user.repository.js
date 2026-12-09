// SQL queries for admin panel users. Only this layer talks to the database. password_hash is never selected here.
const db = require('../../../config/db');

const COLUMNS = `u.id, u.name, u.email, u.is_active, u.last_login_at, u.password_changed_at,
  u.locked_until > NOW() AS is_locked, u.locked_until, u.created_at, u.updated_at,
  u.role_id, r.name AS role_name, r.is_system AS role_is_system, c.name AS created_by_name`;
const FROM = `admin_users u JOIN admin_roles r ON r.id = u.role_id LEFT JOIN admin_users c ON c.id = u.created_by`;

function buildFilters({ search, roleId, status }) {
  const conditions = [];
  const params = [];
  if (search) {
    params.push(`%${search}%`);
    conditions.push(`(u.name ILIKE $${params.length} OR u.email ILIKE $${params.length})`);
  }
  if (roleId) {
    params.push(roleId);
    conditions.push(`u.role_id = $${params.length}`);
  }
  if (status === 'active') conditions.push('u.is_active');
  if (status === 'inactive') conditions.push('NOT u.is_active');
  return { where: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '', params };
}

async function findAll(filters, { limit, offset }) {
  const { where, params } = buildFilters(filters);
  const [list, count] = await Promise.all([
    db.query(
      `SELECT ${COLUMNS} FROM ${FROM} ${where} ORDER BY u.created_at DESC, u.id DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset],
    ),
    db.query(`SELECT COUNT(*) AS total FROM ${FROM} ${where}`, params),
  ]);
  return { items: list.rows, total: count.rows[0].total };
}

async function findById(id) {
  const { rows } = await db.query(`SELECT ${COLUMNS} FROM ${FROM} WHERE u.id = $1`, [id]);
  return rows[0] || null;
}

async function emailTaken(email, exceptId = null) {
  const { rows } = await db.query(
    'SELECT 1 FROM admin_users WHERE LOWER(email) = LOWER($1) AND ($2::BIGINT IS NULL OR id <> $2)',
    [email, exceptId],
  );
  return rows.length > 0;
}

async function findRole(id) {
  const { rows } = await db.query('SELECT id, name, is_system, permissions FROM admin_roles WHERE id = $1', [id]);
  return rows[0] || null;
}

// Active Super Admins other than `exceptId`.
async function countOtherActiveSupers(exceptId) {
  const { rows } = await db.query(
    `SELECT COUNT(*) AS total FROM admin_users u JOIN admin_roles r ON r.id = u.role_id
     WHERE r.is_system AND u.is_active AND u.id <> $1`,
    [exceptId],
  );
  return rows[0].total;
}

async function create({ name, email, passwordHash, roleId, isActive, createdBy }) {
  const { rows } = await db.query(
    `INSERT INTO admin_users (name, email, password_hash, role_id, is_active, created_by, password_changed_at)
     VALUES ($1, $2, $3, $4, $5, $6, NOW()) RETURNING id`,
    [name, email, passwordHash, roleId, isActive, createdBy || null],
  );
  return rows[0].id;
}

async function update(id, { name, email, roleId }) {
  await db.query(
    'UPDATE admin_users SET name = $2, email = $3, role_id = $4, updated_at = NOW() WHERE id = $1',
    [id, name, email, roleId],
  );
}

// Disabling also bumps token_version, so the user is signed out at once.
async function setActive(id, isActive) {
  await db.query(
    `UPDATE admin_users SET is_active = $2,
       token_version = token_version + CASE WHEN $2 THEN 0 ELSE 1 END, updated_at = NOW()
     WHERE id = $1`,
    [id, isActive],
  );
}

// Reset by another admin: signs the user out everywhere and lifts any lockout.
async function setPassword(id, passwordHash) {
  await db.query(
    `UPDATE admin_users SET password_hash = $2, token_version = token_version + 1, password_changed_at = NOW(),
       failed_login_count = 0, locked_until = NULL, updated_at = NOW()
     WHERE id = $1`,
    [id, passwordHash],
  );
}

async function unlock(id) {
  await db.query('UPDATE admin_users SET failed_login_count = 0, locked_until = NULL WHERE id = $1', [id]);
}

// Records they created / updated keep their data; the "by" column becomes empty (ON DELETE SET NULL).
async function remove(id) {
  await db.query('DELETE FROM admin_users WHERE id = $1', [id]);
}

module.exports = {
  findAll, findById, emailTaken, findRole, countOtherActiveSupers, create, update, setActive, setPassword, unlock, remove,
};
