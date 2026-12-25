// Business logic for order devices (IMEIs): saving them against an order, activation, renewal, on/off.
const ApiError = require('../../../utils/ApiError');
const db = require('../../../config/db');
const deviceRepository = require('./device.repository');
const simRepository = require('../sim/sim.repository');
const activationRequests = require('../../activation-request/activation-request.service');
const { addMonths, addDays, daysBetween, monthsLabel } = require('../../../utils/planDates');

const STATUSES = ['not_activated', 'active', 'expiring', 'expired', 'deactivated', 'released'];

// IMEIs can be added once the order is confirmed (the customer can no longer cancel it online).
// Placed and cancelled orders may only have IMEIs removed (e.g. ones saved before this rule).
const ADD_STATUSES = ['confirmed', 'shipped', 'delivered'];
const REMOVE_ONLY_STATUSES = ['placed', 'cancelled'];
// Devices on these orders can be activated.
const ACTIVATE_STATUSES = ADD_STATUSES;

// What the order detail page may do with IMEIs. Once a return is received the devices are freed for good.
const deviceRules = (status, returnStatus = null) => {
  const returned = ['received', 'refunded'].includes(returnStatus);
  return {
    can_edit_devices: !returned && ADD_STATUSES.includes(status),
    can_remove_devices: !returned && (ADD_STATUSES.includes(status) || REMOVE_ONLY_STATUSES.includes(status)),
  };
};

// Nests the customer like the order responses do.
function format({ customer_id: id, customer_name: name, customer_email: email, customer_phone: phone, ...device }) {
  return { ...device, customer: { id, name, email, phone } };
}

async function getOrFail(id) {
  const device = await deviceRepository.findById(id);
  if (!device) throw ApiError.notFound('Device not found');
  return device;
}

async function list(filters, pagination, sort) {
  const { items, total } = await deviceRepository.findAll(filters, pagination, sort);
  return { items: items.map(format), total };
}

// { all (current devices), not_activated, active, expiring, expired, deactivated, released, expiring_days }
async function summary() {
  const counts = Object.fromEntries([['all', 0], ...STATUSES.map((s) => [s, 0])]);
  for (const row of await deviceRepository.countByStatus()) {
    counts[row.status] = row.total;
    if (row.status !== 'released') counts.all += row.total;
  }
  return { ...counts, expiring_days: deviceRepository.EXPIRING_DAYS };
}

async function getById(id) {
  const device = await getOrFail(id);
  const [events, otherRecords] = await Promise.all([
    deviceRepository.findEvents(id),
    deviceRepository.findOtherRecords(device.imei, id),
  ]);
  // other_records: the same IMEI on other orders (earlier cancelled / returned sales, or its current order).
  return { ...format(device), events, other_records: otherRecords };
}

// Runs fn(client, row) with the device row locked; returns the fresh device.
async function change(id, fn) {
  await db.withTransaction(async (client) => {
    const row = await deviceRepository.lock(client, id);
    if (!row) throw ApiError.notFound('Device not found');
    if (row.released_at) {
      throw ApiError.conflict('This IMEI was freed from its order (cancelled / returned). Find its current record to make changes.');
    }
    await fn(client, row);
  });
  return getById(id);
}

function checkActivationDate(date, today) {
  if (date > today) throw ApiError.badRequest('Activation date can\'t be in the future', { activated_on: 'Can\'t be in the future' });
}

// First activation: vehicle number + activation date; the customer's plan runs the device's plan_months (from the
// order line's combination or set on the order's SIM Info tab) from that date. Needs a SIM in the device.
// Also completes the platform's pending activation requests for this device and tells the platform.
async function activate(id, { vehicle_number: vehicle, activated_on: activatedOn, note }, adminId) {
  let requestIds = [];
  const device = await change(id, async (client, row) => {
    if (row.activated_on) throw ApiError.conflict('This device is already activated. Use Renew to extend its plan.');
    if (!ACTIVATE_STATUSES.includes(row.order_status)) {
      throw ApiError.conflict(row.order_status === 'cancelled'
        ? "This device's order is cancelled, so it can't be activated. Remove the IMEI from that order to reuse the device."
        : 'Confirm the order before activating its devices.');
    }
    if (!row.sim_id) {
      throw ApiError.badRequest("Add this device's SIM number on the order's SIM Info tab before activating it");
    }
    checkActivationDate(activatedOn, row.today);
    const expiresOn = addMonths(activatedOn, row.plan_months);
    await deviceRepository.update(client, id, { vehicle_number: vehicle, activated_on: activatedOn, expires_on: expiresOn }, adminId);
    await deviceRepository.addEvent(client, id, { event: 'activated', vehicleNumber: vehicle, newExpiresOn: expiresOn, note, adminId });
    requestIds = await activationRequests.onDeviceActivated(client, id, adminId);
  });
  activationRequests.afterActivation(requestIds);
  return device;
}

// Corrections: vehicle number, activation date (moves the expiry by the same number of days), notes.
function update(id, { vehicle_number: vehicle, activated_on: activatedOn, notes }, adminId) {
  return change(id, async (client, row) => {
    const changes = {};
    if (notes !== undefined) changes.notes = notes;
    if (vehicle !== undefined && vehicle !== row.vehicle_number) {
      if (!row.activated_on) throw ApiError.badRequest('Activate the device first', { vehicle_number: 'Activate the device first' });
      changes.vehicle_number = vehicle;
    }
    if (activatedOn !== undefined && activatedOn !== row.activated_on) {
      if (!row.activated_on) throw ApiError.badRequest('Activate the device first', { activated_on: 'Activate the device first' });
      checkActivationDate(activatedOn, row.today);
      changes.activated_on = activatedOn;
      changes.expires_on = addDays(row.expires_on, daysBetween(row.activated_on, activatedOn));
    }
    if (!Object.keys(changes).length) return;
    await deviceRepository.update(client, id, changes, adminId);
    if (changes.vehicle_number || changes.activated_on) {
      const parts = [];
      if (changes.vehicle_number) parts.push(`Vehicle ${row.vehicle_number} → ${changes.vehicle_number}`);
      if (changes.activated_on) parts.push(`Activation date ${row.activated_on} → ${changes.activated_on}`);
      await deviceRepository.addEvent(client, id, {
        event: 'updated',
        vehicleNumber: changes.vehicle_number || row.vehicle_number,
        oldExpiresOn: changes.expires_on ? row.expires_on : null,
        newExpiresOn: changes.expires_on || null,
        note: parts.join('; '),
        adminId,
      });
    }
  });
}

// + months (default: the device's plan): from the current expiry while the plan is still running (no days
// lost), else from today. This is the customer's plan; the SIM's recharge is tracked on the SIM.
function renew(id, { months, note }, adminId) {
  return change(id, async (client, row) => {
    if (!row.activated_on) throw ApiError.badRequest('Activate the device before renewing it');
    const length = months || row.plan_months;
    const from = row.expires_on >= row.today ? row.expires_on : row.today;
    const expiresOn = addMonths(from, length);
    await deviceRepository.update(client, id, { expires_on: expiresOn }, adminId);
    await deviceRepository.addEvent(client, id, {
      event: 'renewed', vehicleNumber: row.vehicle_number, oldExpiresOn: row.expires_on, newExpiresOn: expiresOn,
      note: [monthsLabel(length), note].filter(Boolean).join(' — '), adminId,
    });
  });
}

// Manual on/off switch.
function setStatus(id, { is_active: isActive, note }, adminId) {
  return change(id, async (client, row) => {
    if (row.is_active === isActive) throw ApiError.badRequest(`Device is already ${isActive ? 'active' : 'deactivated'}`);
    await deviceRepository.update(client, id, { is_active: isActive }, adminId);
    await deviceRepository.addEvent(client, id, {
      event: isActive ? 'reactivated' : 'deactivated', vehicleNumber: row.vehicle_number, note, adminId,
    });
  });
}

// ---- Order detail page ----

async function listForOrder(orderId) {
  return deviceRepository.findByOrder(orderId);
}

// Replaces the IMEIs of the listed order lines. items: [{ order_item_id, imeis: [...] }] (already
// normalized, format-checked and unique within the request). Lines not listed are left unchanged.
// Activated devices can't be removed here; IMEIs used on another order are refused.
async function saveForOrder(order, orderItems, items, adminId) {
  const rules = deviceRules(order.status, order.return_status);
  if (!rules.can_remove_devices) throw ApiError.badRequest('IMEIs can be entered once the order is confirmed');
  const lines = new Map(orderItems.map((item) => [item.id, item]));
  const errors = {};
  items.forEach((item, i) => {
    const line = lines.get(item.order_item_id);
    if (!line) errors[`items.${i}.order_item_id`] = 'Not an item of this order';
    else if (!line.is_device && item.imeis.length) {
      errors[`items.${i}.imeis`] = `${line.product_name} is not a tracking device, so it has no IMEI`;
    } else if (item.imeis.length > line.quantity) {
      errors[`items.${i}.imeis`] = `Only ${line.quantity} IMEI${line.quantity === 1 ? '' : 's'} allowed for this item (quantity ${line.quantity})`;
    }
  });
  if (Object.keys(errors).length) throw ApiError.badRequest('Validation failed', errors);

  const taken = new Map((await deviceRepository.findTakenImeis(items.flatMap((item) => item.imeis), order.id))
    .map((row) => [row.imei, row.order_no]));
  items.forEach((item, i) => item.imeis.forEach((imei, j) => {
    if (taken.has(imei)) errors[`items.${i}.imeis.${j}`] = `Already saved on order ${taken.get(imei)}`;
  }));
  if (Object.keys(errors).length) throw ApiError.conflict('Some IMEIs are already used on other orders', errors);

  await db.withTransaction(async (client) => {
    const existing = await deviceRepository.lockByOrder(client, order.id);
    const removeIds = [];
    const toInsert = [];
    items.forEach((item, i) => {
      const current = existing.filter((row) => Number(row.order_item_id) === item.order_item_id);
      const wanted = new Set(item.imeis);
      for (const row of current) {
        if (wanted.has(row.imei)) continue;
        if (row.activated_on) {
          errors[`items.${i}.imeis`] = `IMEI ${row.imei} is already activated and can't be removed. Deactivate it on the Devices page instead.`;
        } else removeIds.push(row.id);
      }
      const have = new Set(current.map((row) => row.imei));
      for (const imei of item.imeis) if (!have.has(imei)) toInsert.push({ orderItemId: item.order_item_id, imei });
    });
    if (Object.keys(errors).length) throw ApiError.conflict('Activated devices can\'t be removed', errors);
    if (!rules.can_edit_devices && toInsert.length) {
      throw ApiError.badRequest(order.status === 'cancelled'
        ? 'This order is cancelled — IMEIs can only be removed'
        : 'Confirm the order before entering IMEIs');
    }
    // Delete first so an IMEI moved from one line of this order to another doesn't hit the unique index.
    await deviceRepository.removeByIds(client, removeIds);
    for (const row of toInsert) {
      await deviceRepository.insert(client, { orderId: order.id, ...row, adminId });
    }
  });
  return listForOrder(order.id);
}

// SIM Info tab: puts a SIM from stock into each saved device and sets the customer's plan length.
// devices: [{ id, sim_number (null = take the SIM out), plan_months }] — normalized, format-checked and unique
// within the request; devices not listed are left unchanged.
//   - The SIM must be in the SIM list (bulk-added on the SIM Cards page), not blocked, and not in a device of
//     another order. Moving SIMs between devices of this order in one save is fine.
//   - Before activation a change is a correction; after activation it is a swap (the old SIM goes back to stock
//     and the swap is recorded). An activated device keeps a SIM: swap it, don't remove it.
//   - The plan is fixed once activated (renewals choose their own length).
async function saveSimsForOrder(order, devices, adminId) {
  const rules = deviceRules(order.status, order.return_status);
  if (!rules.can_edit_devices) throw ApiError.badRequest('SIM details can be entered once the order is confirmed');
  const errors = {};
  const requestIds = new Set(devices.map((d) => d.id));
  const sims = new Map((await simRepository.findByNumbers(devices.map((d) => d.sim_number).filter(Boolean)))
    .map((row) => [row.sim_number, row]));
  devices.forEach((d, i) => {
    if (!d.sim_number) return;
    const sim = sims.get(d.sim_number);
    const key = `devices.${i}.sim_number`;
    if (!sim) errors[key] = 'Not in the SIM list — add it on the SIM Cards page first';
    else if (sim.is_blocked) errors[key] = 'This SIM is blocked';
    else if (sim.device_id && Number(sim.device_id) !== d.id) {
      if (Number(sim.order_id) !== order.id) errors[key] = `In use in IMEI ${sim.imei} on order ${sim.order_no}`;
      else if (!requestIds.has(Number(sim.device_id))) errors[key] = `Already in IMEI ${sim.imei} on this order — take it out there first`;
    }
  });
  if (Object.keys(errors).length) throw ApiError.conflict("Some SIMs can't be used", errors);

  await db.withTransaction(async (client) => {
    const current = new Map((await deviceRepository.lockByOrder(client, order.id)).map((row) => [Number(row.id), row]));
    const changes = [];
    devices.forEach((d, i) => {
      const row = current.get(d.id);
      if (!row) {
        errors[`devices.${i}.id`] = 'Not a current device of this order — reload the page';
        return;
      }
      const change = {};
      if (d.sim_number !== (row.sim_number || null)) {
        if (row.activated_on && !d.sim_number) errors[`devices.${i}.sim_number`] = 'An activated device needs a SIM — enter the new SIM number';
        else change.simId = d.sim_number ? Number(sims.get(d.sim_number).id) : null;
      }
      if (d.plan_months !== row.plan_months) {
        if (row.activated_on) errors[`devices.${i}.plan_months`] = 'Already activated — the plan is fixed; renew on the Devices page to extend it';
        else change.plan_months = d.plan_months;
      }
      if (Object.keys(change).length) changes.push({ row, change, newSim: d.sim_number });
    });
    if (Object.keys(errors).length) throw ApiError.badRequest('Validation failed', errors);

    // Take every outgoing SIM out first, so SIMs can move between devices of this order.
    for (const { row, change } of changes) {
      if (change.simId === undefined || !row.sim_id) continue;
      await simRepository.closeAssignment(client, row.id, row.activated_on ? 'swapped' : 'corrected', adminId);
      await deviceRepository.update(client, row.id, { sim_id: null }, adminId);
    }
    for (const { row, change, newSim } of changes) {
      const { simId, ...rest } = change;
      if (simId) {
        await deviceRepository.update(client, row.id, { sim_id: simId }, adminId);
        await simRepository.openAssignment(client, simId, row.id, adminId);
      }
      if (Object.keys(rest).length) await deviceRepository.update(client, row.id, rest, adminId);
      if (row.activated_on && simId !== undefined) {
        await deviceRepository.addEvent(client, row.id, {
          event: 'sim_changed', vehicleNumber: row.vehicle_number, note: `SIM ${row.sim_number || '—'} → ${newSim}`, adminId,
        });
      }
    }
  });
  return listForOrder(order.id);
}

// Tracking-device units of the order still without an IMEI (missing) or without a SIM (missingSims, which
// includes units with no IMEI yet): { missing, missingSims, units }. Accessory lines don't count.
async function missingImeis(orderId, orderItems) {
  const counts = new Map((await deviceRepository.countCurrentByItem(orderId)).map((r) => [r.order_item_id, r]));
  const deviceLines = orderItems.filter((item) => item.is_device);
  const units = deviceLines.reduce((n, item) => n + item.quantity, 0);
  const missing = deviceLines.reduce((n, item) => n + Math.max(0, item.quantity - (counts.get(item.id)?.total || 0)), 0);
  const missingSims = deviceLines.reduce((n, item) => n + Math.max(0, item.quantity - (counts.get(item.id)?.with_sim || 0)), 0);
  return { missing, missingSims, units };
}

// Called after an order is cancelled (by the customer or an admin): frees every IMEI that isn't activated
// so the device can go on another order, and records them in the order's admin notes. Activated devices
// stay (they're fitted in a vehicle); the Devices page flags them. Never throws — the cancel already happened.
async function releaseForCancelledOrder(orderId) {
  try {
    return await deviceRepository.releaseUnactivated(orderId);
  } catch (err) {
    console.error(`Freeing the IMEIs of cancelled order ${orderId} failed:`, err.message);
    return [];
  }
}

module.exports = {
  STATUSES, deviceRules, list, summary, getById, activate, update, renew, setStatus, listForOrder, saveForOrder, saveSimsForOrder,
  missingImeis, releaseForCancelledOrder,
};
