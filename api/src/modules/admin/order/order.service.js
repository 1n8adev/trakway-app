// Business logic for orders (admin). Throws ApiError on rule violations.
const ApiError = require('../../../utils/ApiError');
const paymentService = require('../../payment/payment.service');
const orderRepository = require('./order.repository');
const deviceService = require('../device/device.service');
const returnService = require('../../order-return/order-return.service');
const trackingPlatform = require('../../tracking-platform/tracking-platform.service');

const STATUSES = ['pending_payment', 'placed', 'confirmed', 'shipped', 'delivered', 'cancelled'];
const PAYMENT_STATUSES = ['pending', 'paid', 'failed', 'cancelled', 'refunded'];

// Allowed next statuses. Delivered and cancelled are final. pending_payment = online order not paid yet;
// it becomes placed only through a verified Razorpay payment.
const NEXT = {
  pending_payment: ['cancelled'],
  placed: ['confirmed', 'cancelled'],
  confirmed: ['shipped', 'cancelled'],
  shipped: ['delivered'], // no cancelling once it has left; after delivery it can only be returned
  delivered: [],
  cancelled: [],
};

// Nests the customer: customer: { id, name, email, phone }; adds return / refund flags.
function format({ user_id: id, customer_name: name, customer_email: email, customer_phone: phone, ...order }) {
  return { ...order, customer: { id, name, email, phone }, next_statuses: NEXT[order.status], ...returnService.returnInfo(order) };
}

async function getOrFail(id) {
  const order = await orderRepository.findById(id);
  if (!order) throw ApiError.notFound('Order not found');
  return order;
}

async function list(filters, pagination) {
  const { items, total } = await orderRepository.findAll(filters, pagination);
  return { items: items.map(format), total };
}

// { all, placed, confirmed, shipped, delivered, cancelled, pending_payment, return_requested, refund_due }
async function summary() {
  const counts = Object.fromEntries([['all', 0], ...STATUSES.map((s) => [s, 0])]);
  const [rows, attention] = await Promise.all([orderRepository.countByStatus(), orderRepository.countAttention()]);
  for (const row of rows) {
    counts[row.status] = row.total;
    counts.all += row.total;
  }
  return { ...counts, ...attention };
}

async function getById(id) {
  const order = await getOrFail(id);
  const [items, payments, devices] = await Promise.all([
    orderRepository.findItems(id),
    order.payment_method === 'razorpay' ? paymentService.listPayments(id) : [],
    deviceService.listForOrder(id),
  ]);
  // can_refund: refund the online payment through Razorpay (optional; refunds can also be recorded manually).
  const refundable = order.payment_method === 'razorpay' && order.payment_status === 'paid'
    && (order.status === 'cancelled' || order.return_status === 'received');
  // Each item carries its current devices (IMEIs, at most `quantity`) and the ones freed by a cancel / return.
  const withDevices = items.map((item) => ({
    ...item,
    devices: devices.filter((d) => d.order_item_id === item.id && !d.released_at),
    released_devices: devices.filter((d) => d.order_item_id === item.id && d.released_at),
  }));
  // Only tracking-device lines need IMEIs; accessory lines (is_device false) skip the IMEI / SIM steps.
  const current = devices.filter((d) => !d.released_at).length;
  const units = items.filter((item) => item.is_device).reduce((n, item) => n + item.quantity, 0);
  return {
    ...format(order), items: withDevices, payments, can_refund: refundable,
    ...deviceService.deviceRules(order.status, order.return_status),
    imeis_missing: Math.max(0, units - current),
    // Saved devices without a SIM (shipping and activation need one).
    sims_missing: devices.filter((d) => !d.released_at && !d.sim_id).length,
  };
}

// Moves the order to its next status. Cash on Delivery: delivered = paid; cancelled = payment cancelled.
// Razorpay: a paid order that is cancelled is refunded in full; an unpaid one is checked with Razorpay first.
async function setStatus(id, { status, admin_notes: notes, cancel_reason: reason }) {
  const order = await getOrFail(id);
  if (order.status === 'pending_payment' && status === 'cancelled') {
    if (notes !== undefined) await orderRepository.update(id, { admin_notes: notes }, order.status);
    if (await paymentService.cancelUnpaid(id, reason || 'Cancelled by admin')) return getById(id);
    throw ApiError.conflict('The customer has just paid for this order. Refresh to see it as placed.');
  }
  if (order.status === status) throw ApiError.badRequest(`Order is already ${status}`);
  if (!NEXT[order.status].includes(status)) {
    throw ApiError.badRequest(
      NEXT[order.status].length
        ? `A ${order.status} order can only be moved to: ${NEXT[order.status].join(', ')}`
        : `A ${order.status} order can't be changed`,
      { status: 'Not allowed from the current status' },
    );
  }
  // Every tracking device leaves with its IMEI and SIM recorded (accessory lines need neither).
  if (status === 'shipped') {
    const { missing, missingSims, units } = await deviceService.missingImeis(id, await orderRepository.findItems(id));
    if (missing) {
      throw ApiError.badRequest(`Enter the IMEI of every unit before shipping (${units - missing} of ${units} entered).`);
    }
    if (missingSims) {
      throw ApiError.badRequest(`Enter the SIM number of every device on the SIM Info tab before shipping (${units - missingSims} of ${units} entered).`);
    }
  }
  const now = new Date();
  const changes = { status, ...(notes !== undefined && { admin_notes: notes }) };
  if (status === 'confirmed') changes.confirmed_at = now;
  if (status === 'shipped') changes.shipped_at = now;
  const paidOnline = order.payment_method === 'razorpay' && order.payment_status === 'paid';
  if (status === 'delivered') {
    changes.delivered_at = now;
    if (order.payment_method === 'cod') changes.payment_status = 'paid';
  }
  if (status === 'cancelled') {
    // A paid order stays 'paid' (= refund due) until the refund is recorded (then 'refunded').
    Object.assign(changes, { cancelled_at: now, cancel_reason: reason || 'Cancelled by admin', ...(!paidOnline && { payment_status: 'cancelled' }) });
  }
  if (!(await orderRepository.update(id, changes, order.status))) {
    throw ApiError.conflict('This order was just updated by someone else. Please refresh and try again.');
  }
  if (status === 'cancelled') await deviceService.releaseForCancelledOrder(id);
  // Delivered: create the customer's devices on the tracking platform (background, retried on failure).
  if (status === 'delivered') trackingPlatform.orderDelivered(id);
  // Refunds are manual: the admin records them (or uses "Refund via Razorpay") from the order page.
  return getById(id);
}

// Full refund through Razorpay for a cancelled / returned order paid online (instead of recording one by hand).
async function refund(id) {
  const order = await getOrFail(id);
  if (!(order.payment_method === 'razorpay' && order.payment_status === 'paid'
    && (order.status === 'cancelled' || order.return_status === 'received'))) {
    throw ApiError.badRequest('Only cancelled or returned orders paid online can be refunded through Razorpay');
  }
  await paymentService.refundOrder(id, order.cancel_reason || order.return_reason || 'Order returned');
  if (order.return_status === 'received') await orderRepository.markReturnRefunded(id);
  return getById(id);
}

// ---- Returns and manual refunds (rules in modules/order-return) ----

async function startReturn(id, reason) {
  await returnService.requestReturn(await getOrFail(id), 'admin', reason);
  return getById(id);
}

async function receiveReturn(id, adminId) {
  const imeis = await returnService.markReceived(await getOrFail(id), adminId);
  return { order: await getById(id), freed: imeis };
}

async function rejectReturn(id, reason) {
  await returnService.reject(await getOrFail(id), reason);
  return getById(id);
}

async function recordRefund(id, data, adminId) {
  await returnService.recordRefund(await getOrFail(id), data, adminId);
  return getById(id);
}

// Re-reads the order's payments from Razorpay (e.g. the customer says they paid but the order shows unpaid).
async function syncPayment(id) {
  const order = await getOrFail(id);
  if (order.payment_method !== 'razorpay') throw ApiError.badRequest('This order is Cash on Delivery');
  await paymentService.syncOrder(id);
  return getById(id);
}

async function updateNotes(id, notes) {
  const order = await getOrFail(id);
  await orderRepository.update(id, { admin_notes: notes }, order.status);
  return getById(id);
}

// Replaces the IMEIs of the given items (see device.service saveForOrder).
async function saveDevices(id, items, adminId) {
  const order = await getOrFail(id);
  await deviceService.saveForOrder(order, await orderRepository.findItems(id), items, adminId);
  return getById(id);
}

async function saveSims(id, devices, adminId) {
  const order = await getOrFail(id);
  await deviceService.saveSimsForOrder(order, devices, adminId);
  return getById(id);
}

module.exports = { saveSims, startReturn, receiveReturn, rejectReturn, recordRefund, saveDevices, STATUSES, PAYMENT_STATUSES, list, summary, getById, setStatus, updateNotes, refund, syncPayment };
