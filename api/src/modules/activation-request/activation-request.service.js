// Activation requests from the tracking platform: the customer activated a device there (webhook), we compare it
// with our records, and an admin activates the device on the Devices page (PATCH /admin/devices/:id/activate),
// which marks the request activated and tells the platform (tracking-platform.service confirmActivation).
// Nothing is activated automatically.
const ApiError = require('../../utils/ApiError');
const db = require('../../config/db');
const repository = require('./activation-request.repository');
const trackingPlatform = require('../tracking-platform/tracking-platform.service');

const STATUSES = ['pending', 'activated', 'rejected'];
const FEED_LIMIT = 20;

// What does not match our records. Empty = the IMEI is on that order, of that customer, delivered, not active yet.
function checkProblems(data, device) {
  if (!device) return [`IMEI ${data.imei} is not on any current order`];
  const problems = [];
  if (data.order_ref && data.order_ref.toUpperCase() !== device.order_no) {
    problems.push(`Order ${data.order_ref} does not match: this IMEI is on ${device.order_no}`);
  }
  if (device.order_status !== 'delivered') problems.push(`Order ${device.order_no} is ${device.order_status}, not delivered`);
  if (device.activated_on) problems.push(`Device is already activated (since ${device.activated_on})`);
  if (!device.is_active) problems.push('Device is switched off (deactivated) here');
  const otherUser = (data.user_id && device.platform_user_id && data.user_id !== device.platform_user_id)
    || (data.login_account && data.login_account !== device.tracking_login);
  if (otherUser) problems.push("Platform user is not this order's customer");
  return problems;
}

// Webhook: saves the request once per event_id. Returns { id, duplicate, problems }.
async function receive(event) {
  const { data } = event;
  const device = await repository.findDeviceForCheck(data.imei);
  const problems = checkProblems(data, device);
  const id = await repository.insert({
    event_id: event.event_id,
    event: event.event,
    imei: data.imei,
    order_ref: data.order_ref,
    platform_user_id: data.user_id,
    login_account: data.login_account,
    vehicle_number: data.vehicle_number,
    platform_activated_at: data.activated_at,
    occurred_at: event.occurred_at,
    payload: event,
    order_device_id: device?.id ?? null,
    problems,
  });
  return { id, duplicate: id === null, problems };
}

// ---- admin ----

async function list(filters, pagination) {
  return repository.findAll(filters, pagination);
}

async function summary() {
  const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  for (const row of await repository.countByStatus()) counts[row.status] = row.total;
  return counts;
}

async function getById(id) {
  const request = await repository.findById(id);
  if (!request) throw ApiError.notFound('Activation request not found');
  return request;
}

// Admin notifications (polled about every 30 s): pending count + pending requests newer than after_id.
// after_id omitted (first load) → no items, so a fresh page does not show old requests as pop-ups.
async function feed(afterId) {
  const [counts, latest] = await Promise.all([summary(), repository.latestId()]);
  const items = afterId === null ? [] : await repository.findNewerPending(afterId, FEED_LIMIT);
  return { pending: counts.pending, latest_id: latest, items };
}

async function reject(id, adminId, reason) {
  await db.withTransaction(async (client) => {
    const row = await repository.lockPending(id, client);
    if (!row) throw ApiError.notFound('Activation request not found');
    if (row.status !== 'pending') throw ApiError.conflict(`This request is already ${row.status}`);
    await repository.reject(id, adminId, reason, client);
  });
  return getById(id);
}

// Called inside the device activation transaction (admin/device/device.service activate).
// Returns the ids of the requests that are now done, for afterActivation().
function onDeviceActivated(client, deviceId, adminId) {
  return repository.markActivatedForDevice(deviceId, adminId, client, { confirm: trackingPlatform.confirmsActivations() });
}

// After the activation is committed: tell the platform (background, retried on failure).
function afterActivation(requestIds) {
  for (const id of requestIds) trackingPlatform.activationConfirmed(id);
}

module.exports = { STATUSES, receive, list, summary, getById, feed, reject, onDeviceActivated, afterActivation, checkProblems };
