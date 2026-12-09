// SQL queries for admin roles. Only this layer talks to the database.
const db = require('../../../config/db');

const COLUMNS = `r.id, r.name, r.description, r.permissions, r.is_system, r.created_at, r.updated_at,
  (SELECT COUNT(*) FROM admin_users u WHERE u.role_id = r.id) AS user_count`;

async function findAll() {
  const { rows } = await db.query(`SELECT ${COLUMNS} FROM admin_roles r ORDER BY r.is_system DESC, LOWER(r.name)`);
  return rows;
}

async function findById(id) {
  const { rows } = await db.query(`SELECT ${COLUMNS} FROM admin_roles r WHERE r.id = $1`, [id]);
  return rows[0] || null;
}

async function nameTaken(name, exceptId = null) {
  const { rows } = await db.query(
    'SELECT 1 FROM admin_roles WHERE LOWER(name) = LOWER($1) AND ($2::BIGINT IS NULL OR id <> $2)',
    [name, exceptId],
  );
  return rows.length > 0;
}

async function create({ name, description, permissions }) {
  const { rows } = await db.query(
    'INSERT INTO admin_roles (name, description, permissions) VALUES ($1, $2, $3) RETURNING id',
    [name, description, JSON.stringify(permissions)],
  );
  return rows[0].id;
}

async function update(id, { name, description, permissions }) {
  await db.query(
    'UPDATE admin_roles SET name = $2, description = $3, permissions = $4, updated_at = NOW() WHERE id = $1 AND NOT is_system',
    [id, name, description, JSON.stringify(permissions)],
  );
}

async function remove(id) {
  await db.query('DELETE FROM admin_roles WHERE id = $1 AND NOT is_system', [id]);
}

module.exports = { findAll, findById, nameTaken, create, update, remove };
