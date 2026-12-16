// Edit history of purchases and vendor invoices (document_history). Only this layer talks to the database.
const db = require('../../../config/db');

async function add(docType, docId, { action, changes = [], admin }) {
  await db.query(
    `INSERT INTO document_history (doc_type, doc_id, action, changes, admin_id, admin_name)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [docType, docId, action, JSON.stringify(changes), admin?.id || null, admin?.name || null],
  );
}

// Newest first. Each: { id, action, changes: [text], admin_name, created_at }
async function list(docType, docId, limit = 200) {
  const { rows } = await db.query(
    `SELECT h.id, h.action, h.changes, COALESCE(a.name, h.admin_name) AS admin_name, h.created_at
     FROM document_history h LEFT JOIN admin_users a ON a.id = h.admin_id
     WHERE h.doc_type = $1 AND h.doc_id = $2
     ORDER BY h.created_at DESC, h.id DESC LIMIT $3`,
    [docType, docId, limit],
  );
  return rows;
}

module.exports = { add, list };
