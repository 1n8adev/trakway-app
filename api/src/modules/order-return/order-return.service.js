// Returns and manual refunds, shared by the admin order page and the customer's website account.
//
// Return: delivered order, requested by the customer (within RETURN_DAYS of delivery) or an admin (any time)
//   -> admin marks the device received back (all its IMEIs are freed for other orders) -> admin records the refund.
//   An admin can reject a request instead.
// Refund (manual): for a cancelled order still marked paid, or a received return. Sets payment_status 'refunded'.
const ApiError = require('../../utils/ApiError');
const db = require('../../config/db');
const deviceRepository = require('../admin/device/device.repository');
const returnRepository = require('./order-return.repository');

const RETURN_DAYS = 7;
const REFUND_METHODS = ['bank_transfer', 'upi', 'cash', 'cheque', 'razorpay', 'other'];

// 'YYYY-MM-DD' in India time for a timestamp.
const istDate = (value) => new Date(new Date(value).getTime() + 330 * 60000).toISOString().slice(0, 10);

function addDays(date, days) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Last day (IST) a customer can ask for a return, or null if not delivered.
const returnDeadline = (order) => (order.delivered_at ? addDays(istDate(order.delivered_at), RETURN_DAYS) : null);

const refundDue = (order) => order.payment_status === 'paid'
  && (order.status === 'cancelled' || order.return_status === 'received');

// Flags + dates shared by the admin and website order responses.
function returnInfo(order) {
  const deadline = returnDeadline(order);
  const today = istDate(Date.now());
  const open = order.status === 'delivered' && !order.return_status;
  return {
    return_days: RETURN_DAYS,
    return_deadline: deadline,
    can_request_return: open && !!deadline && today <= deadline, // customer
    can_start_return: open, // admin (no time limit)
    refund_due: refundDue(order),
  };
}

// by: 'customer' (deadline applies) | 'admin'
async function requestReturn(order, by, reason) {
  if (order.status !== 'delivered') throw ApiError.badRequest('Only delivered orders can be returned');
  if (order.return_status) throw ApiError.conflict(`A return for this order is already ${order.return_status}`);
  if (by === 'customer' && !returnInfo(order).can_request_return) {
    throw ApiError.badRequest(`Returns are accepted within ${RETURN_DAYS} days of delivery. Please contact support.`);
  }
  if (!(await returnRepository.requestReturn(order.id, { reason, by }))) {
    throw ApiError.conflict('This order was just updated. Please refresh and try again.');
  }
}

// Device received back: frees every IMEI of the order (even activated ones) so they can go on another order.
async function markReceived(order, adminId) {
  if (order.return_status !== 'requested') throw ApiError.badRequest('There is no open return request for this order');
  return db.withTransaction(async (client) => {
    if (!(await returnRepository.markReceived(client, order.id))) {
      throw ApiError.conflict('This order was just updated. Please refresh and try again.');
    }
    const imeis = await deviceRepository.release(client, order.id, { reason: 'returned', adminId });
    if (imeis.length) {
      await deviceRepository.appendOrderNote(client, order.id, `Return received — IMEIs freed: ${imeis.join(', ')}`);
    }
    return imeis;
  });
}

async function reject(order, reason) {
  if (order.return_status !== 'requested') throw ApiError.badRequest('There is no open return request for this order');
  if (!(await returnRepository.reject(order.id, reason))) {
    throw ApiError.conflict('This order was just updated. Please refresh and try again.');
  }
}

// { amount, method, reference, refunded_on, note? } — amount up to the order total.
async function recordRefund(order, { amount, method, reference, refunded_on: refundedOn, note }, adminId) {
  if (!refundDue(order)) {
    throw ApiError.badRequest(order.payment_status === 'refunded'
      ? 'This order is already refunded'
      : 'A refund can be recorded for a cancelled paid order, or after the returned device is received');
  }
  if (amount > order.total) {
    throw ApiError.badRequest('Refund can\'t be more than the order total', { amount: `At most ${order.total}` });
  }
  if (!(await returnRepository.recordRefund(order.id, { amount, method, reference, refundedOn, note }, adminId))) {
    throw ApiError.conflict('This order was just updated. Please refresh and try again.');
  }
}

module.exports = { RETURN_DAYS, REFUND_METHODS, returnInfo, requestReturn, markReceived, reject, recordRefund };
