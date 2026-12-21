// SQL queries for expenses. Only this layer talks to the database.
const db = require('../../../config/db');

const SELECT = `SELECT e.id, e.spent_on, e.title, e.category, e.amount, e.currency, e.method, e.notes, e.paid_from,
    e.claim_status, e.attachment, e.attachment_name, e.created_by, COALESCE(a.name, e.created_by_name) AS created_by_name,
    e.decided_at, d.name AS decided_by_name, e.reject_reason,
    e.reimbursed_on, e.reimbursed_method, e.reimbursed_reference, r.name AS reimbursed_by_name,
    e.created_at, e.updated_at
  FROM expenses e
  LEFT JOIN admin_users a ON a.id = e.created_by
  LEFT JOIN admin_users d ON d.id = e.decided_by
  LEFT JOIN admin_users r ON r.id = e.reimbursed_by`;

// ownerId: only that admin's expenses. counted: leave out claims that are waiting or rejected.
function buildWhere({ search, category, status, from, to, ownerId, counted }) {
  const conditions = [];
  const params = [];
  const add = (value, sql) => {
    params.push(value);
    conditions.push(sql(`$${params.length}`));
  };
  if (ownerId) add(ownerId, (p) => `e.created_by = ${p}`);
  if (search) {
    add(`%${search}%`, (p) => `(e.title ILIKE ${p} OR e.notes ILIKE ${p} OR e.created_by_name ILIKE ${p}
      OR EXISTS (SELECT 1 FROM admin_users u WHERE u.id = e.created_by AND u.name ILIKE ${p}))`);
  }
  if (category) add(category, (p) => `e.category = ${p}`);
  if (status) add(status, (p) => `e.claim_status = ${p}`);
  if (from) add(from, (p) => `e.spent_on >= ${p}`);
  if (to) add(to, (p) => `e.spent_on <= ${p}`);
  if (counted) conditions.push(`(e.claim_status IS NULL OR e.claim_status IN ('approved', 'reimbursed'))`);
  return { where: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '', params };
}

async function findAll(filters, { limit, offset }) {
  const { where, params } = buildWhere(filters);
  const [list, count] = await Promise.all([
    db.query(
      `${SELECT} ${where} ORDER BY e.spent_on DESC, e.id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset],
    ),
    db.query(`SELECT COUNT(*) AS total FROM expenses e ${where}`, params),
  ]);
  return { items: list.rows, total: count.rows[0].total };
}

async function totals(filters) {
  const { where, params } = buildWhere(filters);
  const { rows } = await db.query(`SELECT e.currency, SUM(e.amount) AS total FROM expenses e ${where} GROUP BY e.currency`, params);
  return { INR: 0, USD: 0, ...Object.fromEntries(rows.map((r) => [r.currency, r.total])) };
}

async function findById(id) {
  const { rows } = await db.query(`${SELECT} WHERE e.id = $1`, [id]);
  return rows[0] || null;
}

async function create(data) {
  const keys = Object.keys(data);
  const { rows } = await db.query(
    `INSERT INTO expenses (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
    keys.map((key) => data[key] ?? null),
  );
  return rows[0].id;
}

// UPDATE with extra conditions; true when the row matched. Column names come from the service, never the client.
async function updateWhere(id, changes, conditions, extra) {
  const keys = Object.keys(changes);
  const sets = keys.map((key, i) => `${key} = $${i + 1}`).join(', ');
  const params = [...keys.map((key) => changes[key]), id, ...extra];
  const next = (n) => `$${keys.length + 1 + n}`;
  const { rowCount } = await db.query(
    `UPDATE expenses SET ${sets}, updated_at = NOW() WHERE id = ${next(0)} AND ${conditions(next)}`,
    params,
  );
  return rowCount > 0;
}

// Edit, only while the claim status and bill are still what was read (nobody approved or replaced it meanwhile).
const update = (id, changes, existing) =>
  updateWhere(
    id,
    changes,
    (p) => `claim_status IS NOT DISTINCT FROM ${p(1)}::varchar AND attachment IS NOT DISTINCT FROM ${p(2)}::varchar`,
    [existing.claim_status, existing.attachment],
  );

const decide = (id, from, { amount, currency }, changes) =>
  updateWhere(id, changes, (p) => `claim_status = ANY(${p(1)}) AND amount = ${p(2)} AND currency = ${p(3)}`, [from, amount, currency]);

async function remove(id, claimStatus) {
  const { rowCount } = await db.query(
    'DELETE FROM expenses WHERE id = $1 AND claim_status IS NOT DISTINCT FROM $2::varchar',
    [id, claimStatus],
  );
  return rowCount > 0;
}

module.exports = { findAll, totals, findById, create, update, decide, remove };
