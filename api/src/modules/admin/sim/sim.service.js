// Business logic for SIM cards: bulk add, edit, recharge (one or many), block / unblock, delete.
// Putting a SIM into a device happens on the order's SIM Info tab (device.service saveSimsForOrder).
const ApiError = require('../../../utils/ApiError');
const db = require('../../../config/db');
const { addMonths, monthsLabel } = require('../../../utils/planDates');
const simRepository = require('./sim.repository');

const STATUSES = ['in_stock', 'in_use', 'blocked'];
const RECHARGE_STATUSES = ['not_recharged', 'active', 'expiring', 'expired'];

async function getOrFail(id) {
  const sim = await simRepository.findById(id);
  if (!sim) throw ApiError.notFound('SIM not found');
  return sim;
}

const list = (filters, pagination, sort) => simRepository.findAll(filters, pagination, sort);

// { status: { all, in_stock, in_use, blocked }, recharge: { not_recharged, active, expiring, expired }, operators, expiring_days }
async function summary() {
  const { status, recharge, operators } = await simRepository.summary();
  const counts = Object.fromEntries([['all', 0], ...STATUSES.map((s) => [s, 0])]);
  for (const row of status) {
    counts[row.key] = row.total;
    counts.all += row.total;
  }
  const recharges = Object.fromEntries(RECHARGE_STATUSES.map((s) => [s, 0]));
  for (const row of recharge) recharges[row.key] = row.total;
  return { status: counts, recharge: recharges, operators, expiring_days: simRepository.EXPIRING_DAYS };
}

async function getById(id) {
  const sim = await getOrFail(id);
  const [recharges, assignments] = await Promise.all([simRepository.findRecharges(id), simRepository.findAssignments(id)]);
  return { ...sim, recharges, assignments };
}

// Bulk add from a purchase: { sim_numbers: [...], mobile_numbers?: [...] (same order), operator, purchased_on?,
// batch?, recharge_expires_on? (validity the SIMs came with), notes? }. Already-listed numbers are refused.
async function createMany(data, adminId) {
  const sims = data.sim_numbers.map((simNumber, i) => ({
    sim_number: simNumber,
    mobile_number: data.mobile_numbers?.[i] || null,
    operator: data.operator,
    purchased_on: data.purchased_on,
    batch: data.batch,
    recharge_expires_on: data.recharge_expires_on,
    notes: data.notes,
  }));
  const existing = await simRepository.findExisting({
    simNumbers: sims.map((s) => s.sim_number),
    mobileNumbers: sims.map((s) => s.mobile_number).filter(Boolean),
  });
  const errors = {};
  const takenSims = new Set(existing.map((r) => r.sim_number));
  const takenMobiles = new Set(existing.map((r) => r.mobile_number).filter(Boolean));
  sims.forEach((s, i) => {
    if (takenSims.has(s.sim_number)) errors[`sim_numbers.${i}`] = 'Already in the SIM list';
    if (s.mobile_number && takenMobiles.has(s.mobile_number)) errors[`mobile_numbers.${i}`] = 'Mobile number already used by another SIM';
  });
  if (Object.keys(errors).length) throw ApiError.conflict('Some SIMs are already in the list', errors);
  const ids = await db.withTransaction((client) => simRepository.insertMany(client, sims, adminId));
  return { created: ids.length, ids };
}

// Edit details. The SIM number can only be corrected while the SIM has never been in a device.
async function update(id, data, adminId) {
  const sim = await getById(id);
  if (data.sim_number !== undefined && data.sim_number !== sim.sim_number && sim.assignments.length) {
    throw ApiError.badRequest('This SIM has been in a device, so its number can\'t change', { sim_number: 'Locked — the SIM has been used' });
  }
  const existing = await simRepository.findExisting({
    simNumbers: data.sim_number ? [data.sim_number] : [],
    mobileNumbers: data.mobile_number ? [data.mobile_number] : [],
  }, id);
  const errors = {};
  if (existing.some((r) => r.sim_number === data.sim_number)) errors.sim_number = 'Already in the SIM list';
  if (data.mobile_number && existing.some((r) => r.mobile_number === data.mobile_number)) errors.mobile_number = 'Mobile number already used by another SIM';
  if (Object.keys(errors).length) throw ApiError.conflict('Already in use', errors);
  await db.withTransaction((client) => simRepository.update(client, id, data, adminId));
  return getById(id);
}

// Recharge one or more SIMs: + months from the current validity while it is still running (no days lost),
// else from the recharge date. amount is per SIM. Blocked SIMs are refused.
async function recharge(ids, { months, recharged_on: rechargedOn, amount, reference, note }, adminId) {
  const results = await db.withTransaction(async (client) => {
    const rows = await simRepository.lockMany(client, ids);
    const found = new Set(rows.map((r) => Number(r.id)));
    const missing = ids.filter((id) => !found.has(id));
    if (missing.length) throw ApiError.notFound(`SIM not found: ${missing.join(', ')}`);
    const blocked = rows.filter((r) => r.is_blocked);
    if (blocked.length) {
      throw ApiError.badRequest(`Blocked SIMs can't be recharged: ${blocked.map((r) => r.sim_number).join(', ')}`);
    }
    const date = rechargedOn || rows[0]?.today;
    if (rows.length && date > rows[0].today) throw ApiError.badRequest('Recharge date can\'t be in the future', { recharged_on: 'Can\'t be in the future' });
    const out = [];
    for (const row of rows) {
      const from = row.recharge_expires_on && row.recharge_expires_on >= date ? row.recharge_expires_on : date;
      const newExpiresOn = addMonths(from, months);
      await simRepository.update(client, row.id, { recharge_expires_on: newExpiresOn }, adminId);
      await simRepository.addRecharge(client, {
        simId: row.id, months, rechargedOn: date, oldExpiresOn: row.recharge_expires_on, newExpiresOn, amount, reference, note, adminId,
      });
      out.push({ id: Number(row.id), sim_number: row.sim_number, recharge_expires_on: newExpiresOn });
    }
    return out;
  });
  return { recharged: results.length, months, label: monthsLabel(months), items: results };
}

// Block (lost / damaged / deactivated by the operator) or unblock. A SIM inside a device must be swapped out first.
async function setBlocked(id, { is_blocked: isBlocked, reason }, adminId) {
  await db.withTransaction(async (client) => {
    const [row] = await simRepository.lockMany(client, [id]);
    if (!row) throw ApiError.notFound('SIM not found');
    if (row.is_blocked === isBlocked) throw ApiError.badRequest(`SIM is already ${isBlocked ? 'blocked' : 'unblocked'}`);
    if (isBlocked && row.in_use) {
      throw ApiError.conflict('This SIM is in a device. Swap it out on the order\'s SIM Info tab before blocking it.');
    }
    await simRepository.update(client, id, { is_blocked: isBlocked, blocked_reason: isBlocked ? reason || null : null }, adminId);
  });
  return getById(id);
}

async function remove(id) {
  await getOrFail(id);
  if (!(await simRepository.remove(id))) {
    throw ApiError.conflict('This SIM has been in a device, so it is kept for the record. Block it instead.');
  }
}

module.exports = { STATUSES, RECHARGE_STATUSES, list, summary, getById, createMany, update, recharge, setBlocked, remove };
