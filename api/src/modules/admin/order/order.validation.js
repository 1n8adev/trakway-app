// Request validators for orders (admin), used with middlewares/validate.
const { normalizeImei, imeiError, normalizeSim, simError, monthsError } = require('../../../utils/device');

const STATUSES = ['placed', 'confirmed', 'shipped', 'delivered', 'cancelled'];

function normalize(req, res, next) {
  const body = { ...(req.body || {}) };
  for (const key of ['status', 'admin_notes', 'cancel_reason']) {
    if (typeof body[key] === 'string') body[key] = body[key].trim();
  }
  if (body.admin_notes === '') body.admin_notes = null;
  if (body.cancel_reason === '') body.cancel_reason = null;
  req.body = body;
  next();
}

const notesError = (value) => (value !== undefined && value !== null && (typeof value !== 'string' || value.length > 5000)
  ? 'admin_notes must be at most 5000 characters' : null);

// PATCH /orders/:id/status — { status, admin_notes?, cancel_reason? }
function status(body) {
  const errors = {};
  if (!STATUSES.includes(body.status)) errors.status = `status must be ${STATUSES.join(', ')}`;
  if (notesError(body.admin_notes)) errors.admin_notes = notesError(body.admin_notes);
  if (body.cancel_reason !== undefined && body.cancel_reason !== null
    && (typeof body.cancel_reason !== 'string' || body.cancel_reason.length > 255)) {
    errors.cancel_reason = 'cancel_reason must be at most 255 characters';
  }
  return errors;
}

// PATCH /orders/:id — { admin_notes }
function update(body) {
  if (body.admin_notes === undefined) return { admin_notes: 'admin_notes is required (empty to clear)' };
  const message = notesError(body.admin_notes);
  return message ? { admin_notes: message } : {};
}

// PUT /orders/:id/devices — { items: [{ order_item_id, imeis: ['356938035643809', ...] }] }
// Blank IMEI boxes are dropped; spaces/dashes are removed.
function normalizeDevices(req, res, next) {
  const items = req.body?.items;
  if (Array.isArray(items)) {
    req.body = {
      items: items.map((item) => ({
        order_item_id: Number(item?.order_item_id),
        imeis: Array.isArray(item?.imeis) ? item.imeis.map(normalizeImei).filter((imei) => imei !== '' && imei != null) : item?.imeis,
      })),
    };
  }
  next();
}

function devices(body) {
  if (!Array.isArray(body.items)) return { items: 'items must be an array' };
  const errors = {};
  const seenItems = new Set();
  const seenImeis = new Map(); // imei -> "i.j" of its first box
  body.items.forEach((item, i) => {
    if (!Number.isInteger(item.order_item_id) || item.order_item_id <= 0) errors[`items.${i}.order_item_id`] = 'order_item_id is required';
    else if (seenItems.has(item.order_item_id)) errors[`items.${i}.order_item_id`] = 'Item listed twice';
    seenItems.add(item.order_item_id);
    if (!Array.isArray(item.imeis)) {
      errors[`items.${i}.imeis`] = 'imeis must be an array';
      return;
    }
    item.imeis.forEach((imei, j) => {
      const message = typeof imei === 'string' ? imeiError(imei) : 'IMEI must be text';
      if (message) errors[`items.${i}.imeis.${j}`] = message;
      else if (seenImeis.has(imei)) errors[`items.${i}.imeis.${j}`] = 'Same IMEI entered twice';
      else seenImeis.set(imei, `${i}.${j}`);
    });
  });
  return errors;
}

// ---- Returns and manual refunds ----
const REFUND_METHODS = ['bank_transfer', 'upi', 'cash', 'cheque', 'razorpay', 'other'];
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function normalizeReturn(req, res, next) {
  const body = { ...(req.body || {}) };
  for (const key of ['reason', 'method', 'reference', 'refunded_on', 'note']) {
    if (typeof body[key] === 'string') body[key] = body[key].trim();
    if (body[key] === '') body[key] = null;
  }
  if (body.amount !== undefined && body.amount !== null && body.amount !== '') body.amount = Number(body.amount);
  req.body = body;
  next();
}

const requiredText = (value, max, label) => {
  if (!value) return `${label} is required`;
  if (typeof value !== 'string' || value.length > max) return `${label} must be at most ${max} characters`;
  return null;
};

// POST /orders/:id/return — { reason }
function returnRequest(body) {
  const message = requiredText(body.reason, 500, 'Reason');
  return message ? { reason: message } : {};
}

// PATCH /orders/:id/return/reject — { reason }
function returnReject(body) {
  const message = requiredText(body.reason, 255, 'Reason');
  return message ? { reason: message } : {};
}

// POST /orders/:id/refund-record — { amount, method, reference?, refunded_on, note? }
function refundRecord(body) {
  const errors = {};
  if (typeof body.amount !== 'number' || !Number.isFinite(body.amount) || body.amount <= 0) errors.amount = 'Enter the refunded amount';
  else if (Math.round(body.amount * 100) !== body.amount * 100) errors.amount = 'At most 2 decimal places';
  if (!REFUND_METHODS.includes(body.method)) errors.method = `method must be ${REFUND_METHODS.join(', ')}`;
  // Reference (UTR / cheque no / Razorpay refund id) is required except for cash.
  if (body.method !== 'cash' && !body.reference) errors.reference = 'Enter the UTR / reference number';
  else if (body.reference && body.reference.length > 100) errors.reference = 'At most 100 characters';
  if (!body.refunded_on || !DATE_REGEX.test(body.refunded_on) || Number.isNaN(Date.parse(body.refunded_on))) {
    errors.refunded_on = 'Refund date must be YYYY-MM-DD';
  } else {
    const todayIst = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
    if (body.refunded_on > todayIst) errors.refunded_on = "Can't be in the future";
  }
  if (body.note && body.note.length > 500) errors.note = 'At most 500 characters';
  return errors;
}

// PUT /orders/:id/sims — { devices: [{ id, sim_number, plan_months }] }
// sim_number: spaces/dashes removed, blank = no SIM (take it out).
function normalizeSims(req, res, next) {
  const body = { ...(req.body || {}) };
  if (Array.isArray(body.devices)) {
    body.devices = body.devices.map((d) => {
      if (!d || typeof d !== 'object') return d;
      const sim = normalizeSim(d.sim_number);
      return {
        id: Number(d.id),
        sim_number: sim === '' || sim == null ? null : sim,
        plan_months: typeof d.plan_months === 'string' ? Number(d.plan_months) : d.plan_months,
      };
    });
  }
  req.body = body;
  next();
}

function sims(body) {
  const errors = {};
  if (!Array.isArray(body.devices) || !body.devices.length) return { devices: 'devices must be a non-empty array' };
  const seenIds = new Set();
  const seenSims = new Map();
  body.devices.forEach((d, i) => {
    if (!d || typeof d !== 'object') {
      errors[`devices.${i}`] = 'Each device must be an object';
      return;
    }
    if (!Number.isInteger(d.id) || d.id <= 0) errors[`devices.${i}.id`] = 'id is required';
    else if (seenIds.has(d.id)) errors[`devices.${i}.id`] = 'Device listed twice';
    else seenIds.add(d.id);
    if (d.sim_number !== null) {
      const message = simError(d.sim_number);
      if (message) errors[`devices.${i}.sim_number`] = message;
      else if (seenSims.has(d.sim_number)) errors[`devices.${i}.sim_number`] = `Same SIM as unit ${seenSims.get(d.sim_number) + 1}`;
      else seenSims.set(d.sim_number, i);
    }
    const planError = monthsError(d.plan_months, 'Plan');
    if (planError) errors[`devices.${i}.plan_months`] = planError;
  });
  return errors;
}

module.exports = {
  normalizeSims, sims,
  normalize, status, update, normalizeDevices, devices, normalizeReturn, returnRequest, returnReject, refundRecord,
};
