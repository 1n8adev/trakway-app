// SQL queries for device models. Only this layer talks to the database.
const db = require('../../../config/db');

// products = the products mapped to the model: [{ id, name }].
const COLUMNS = `m.id, m.model_code, m.display_name, m.manufacturer, m.protocol, m.is_active, m.created_at, m.updated_at,
  COALESCE((SELECT json_agg(json_build_object('id', p.id, 'name', p.name) ORDER BY p.name)
    FROM products p WHERE p.device_model_id = m.id), '[]'::json) AS products`;

async function findAll({ search, isActive }, { limit, offset }) {
  const conditions = [];
  const params = [];
  if (search) {
    params.push(`%${search}%`);
    const p = `$${params.length}`;
    conditions.push(`(m.model_code ILIKE ${p} OR m.display_name ILIKE ${p} OR m.manufacturer ILIKE ${p} OR m.protocol ILIKE ${p})`);
  }
  if (isActive !== undefined) {
    params.push(isActive);
    conditions.push(`m.is_active = $${params.length}`);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const [list, count] = await Promise.all([
    db.query(
      `SELECT ${COLUMNS} FROM device_models m ${where}
       ORDER BY LOWER(m.model_code) LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset],
    ),
    db.query(`SELECT COUNT(*) AS total FROM device_models m ${where}`, params),
  ]);
  return { items: list.rows, total: count.rows[0].total };
}

async function findOptions() {
  const { rows } = await db.query('SELECT id, model_code, display_name, is_active FROM device_models ORDER BY LOWER(model_code)');
  return rows;
}

async function findById(id) {
  const { rows } = await db.query(`SELECT ${COLUMNS} FROM device_models m WHERE m.id = $1`, [id]);
  return rows[0] || null;
}

// Column names come from the service, never the client.
async function create(data) {
  const keys = Object.keys(data);
  const { rows } = await db.query(
    `INSERT INTO device_models (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
    keys.map((key) => data[key]),
  );
  return rows[0].id;
}

async function update(id, data) {
  const keys = Object.keys(data);
  await db.query(
    `UPDATE device_models SET ${keys.map((key, i) => `${key} = $${i + 1}`).join(', ')}, updated_at = NOW() WHERE id = $${keys.length + 1}`,
    [...keys.map((key) => data[key]), id],
  );
}

async function remove(id) {
  await db.query('DELETE FROM device_models WHERE id = $1', [id]);
}

module.exports = { findAll, findOptions, findById, create, update, remove };
