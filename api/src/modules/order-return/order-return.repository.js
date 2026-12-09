// SQL for order returns and manual refunds. Every write is guarded by the state it expects
// (returns false if the order changed meanwhile).
const db = require('../../config/db');

async function requestReturn(id, { reason, by }) {
  const { rowCount } = await db.query(
    `UPDATE orders SET return_status = 'requested', return_reason = $2, return_requested_by = $3,
       return_requested_at = NOW(), updated_at = NOW()
     WHERE id = $1 AND status = 'delivered' AND return_status IS NULL`,
    [id, reason, by],
  );
  return rowCount === 1;
}

async function markReceived(client, id) {
  const { rowCount } = await client.query(
    `UPDATE orders SET return_status = 'received', return_received_at = NOW(), updated_at = NOW()
     WHERE id = $1 AND return_status = 'requested'`,
    [id],
  );
  return rowCount === 1;
}

async function reject(id, reason) {
  const { rowCount } = await db.query(
    `UPDATE orders SET return_status = 'rejected', return_rejected_at = NOW(), return_reject_reason = $2, updated_at = NOW()
     WHERE id = $1 AND return_status = 'requested'`,
    [id, reason],
  );
  return rowCount === 1;
}

// Refund due: still marked paid, and either cancelled or its return was received.
async function recordRefund(id, { amount, method, reference, refundedOn, note }, adminId) {
  const { rowCount } = await db.query(
    `UPDATE orders SET payment_status = 'refunded',
       return_status = CASE WHEN return_status = 'received' THEN 'refunded' ELSE return_status END,
       refund_amount = $2, refund_method = $3, refund_reference = $4, refunded_on = $5, refund_note = $6,
       refund_recorded_by = $7, refund_recorded_at = NOW(), updated_at = NOW()
     WHERE id = $1 AND payment_status = 'paid' AND (status = 'cancelled' OR return_status = 'received')`,
    [id, amount, method, reference, refundedOn, note || null, adminId || null],
  );
  return rowCount === 1;
}

module.exports = { requestReturn, markReceived, reject, recordRefund };
