// Request validators for SIM cards, used with middlewares/validate.
const { normalizeSim, simError, normalizeMobile, monthsError } = require('../../../utils/device');

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const trimOrNull = (value) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};

// A list sent as an array, or as text with one number per line / separated by spaces, commas or semicolons.
const toList = (value) => {
  if (typeof value === 'string') return value.split(/[\s,;]+/).filter(Boolean);
  return value;
};

const toNumber = (value) => (typeof value === 'string' && value.trim() !== '' && !Number.isNaN(Number(value)) ? Number(value) : value);

function normalize(req, res, next) {
  const body = { ...(req.body || {}) };
  if (body.sim_numbers !== undefined) {
    const list = toList(body.sim_numbers);
    body.sim_numbers = Array.isArray(list) ? list.map(normalizeSim).filter((v) => v !== '' && v != null) : list;
  }
  if (body.mobile_numbers !== undefined) {
    const list = toList(body.mobile_numbers);
    body.mobile_numbers = Array.isArray(list) ? list.map((v) => (v ? normalizeMobile(String(v)) : null)) : list;
  }
  if (body.sim_number !== undefined) body.sim_number = normalizeSim(body.sim_number);
  if (body.mobile_number !== undefined) body.mobile_number = body.mobile_number ? normalizeMobile(String(body.mobile_number)) || null : null;
  for (const key of ['operator', 'purchased_on', 'batch', 'recharge_expires_on', 'recharged_on', 'notes', 'note', 'reference', 'reason']) {
    if (body[key] !== undefined) body[key] = trimOrNull(body[key]);
  }
  if (body.months !== undefined) body.months = toNumber(body.months);
  if (body.amount !== undefined) body.amount = body.amount === '' || body.amount === null ? null : toNumber(body.amount);
  if (Array.isArray(body.ids)) body.ids = body.ids.map(Number);
  if (body.is_blocked === 'true') body.is_blocked = true;
  if (body.is_blocked === 'false') body.is_blocked = false;
  req.body = body;
  next();
}

const dateError = (value, label) => (value != null && (!DATE_REGEX.test(value) || Number.isNaN(Date.parse(value)))
  ? `${label} must be YYYY-MM-DD` : null);
const textError = (value, max, label) => (value != null && (typeof value !== 'string' || value.length > max)
  ? `${label} must be at most ${max} characters` : null);
const mobileError = (value) => (value && !/^[6-9]\d{9}$/.test(value) ? 'Enter a 10-digit mobile number' : null);
const operatorError = (value) => (!value ? 'Operator is required' : textError(value, 30, 'Operator'));

function collect(checks) {
  return Object.fromEntries(Object.entries(checks).filter(([, message]) => message));
}

// POST /sims — { sim_numbers: [...], mobile_numbers?: [...], operator, purchased_on?, batch?, recharge_expires_on?, notes? }
function create(body) {
  const errors = collect({
    operator: operatorError(body.operator),
    purchased_on: dateError(body.purchased_on, 'Purchase date'),
    batch: textError(body.batch, 60, 'Batch / bill no'),
    recharge_expires_on: dateError(body.recharge_expires_on, 'Recharge valid till'),
    notes: textError(body.notes, 500, 'Notes'),
  });
  if (!Array.isArray(body.sim_numbers) || !body.sim_numbers.length) {
    errors.sim_numbers = 'Enter at least one SIM number';
    return errors;
  }
  if (body.sim_numbers.length > 500) errors.sim_numbers = 'At most 500 SIMs at a time';
  const seen = new Map();
  body.sim_numbers.forEach((sim, i) => {
    const message = simError(sim);
    if (message) errors[`sim_numbers.${i}`] = message;
    else if (seen.has(sim)) errors[`sim_numbers.${i}`] = `Same as line ${seen.get(sim) + 1}`;
    else seen.set(sim, i);
  });
  if (body.mobile_numbers !== undefined) {
    if (!Array.isArray(body.mobile_numbers)) errors.mobile_numbers = 'mobile_numbers must be a list';
    else {
      if (body.mobile_numbers.length > body.sim_numbers.length) errors.mobile_numbers = 'More mobile numbers than SIM numbers';
      const seenMobile = new Set();
      body.mobile_numbers.forEach((mobile, i) => {
        const message = mobileError(mobile);
        if (message) errors[`mobile_numbers.${i}`] = message;
        else if (mobile && seenMobile.has(mobile)) errors[`mobile_numbers.${i}`] = 'Mobile number entered twice';
        else if (mobile) seenMobile.add(mobile);
      });
    }
  }
  return errors;
}

// PUT /sims/:id — { sim_number?, mobile_number?, operator?, purchased_on?, batch?, notes? }
function update(body) {
  return collect({
    sim_number: body.sim_number !== undefined ? simError(body.sim_number) : null,
    mobile_number: mobileError(body.mobile_number),
    operator: body.operator !== undefined ? operatorError(body.operator) : null,
    purchased_on: dateError(body.purchased_on, 'Purchase date'),
    batch: textError(body.batch, 60, 'Batch / bill no'),
    notes: textError(body.notes, 500, 'Notes'),
  });
}

const rechargeFields = (body) => ({
  months: monthsError(body.months),
  recharged_on: dateError(body.recharged_on, 'Recharge date'),
  amount: body.amount != null && (typeof body.amount !== 'number' || body.amount < 0 || body.amount > 1e7) ? 'Enter a valid amount' : null,
  reference: textError(body.reference, 100, 'Reference'),
  note: textError(body.note, 500, 'Note'),
});

// POST /sims/:id/recharge — { months, recharged_on?, amount?, reference?, note? }
function recharge(body) {
  return collect(rechargeFields(body));
}

// POST /sims/recharge — { ids: [...], months, recharged_on?, amount? (per SIM), reference?, note? }
function rechargeMany(body) {
  const errors = collect(rechargeFields(body));
  if (!Array.isArray(body.ids) || !body.ids.length) errors.ids = 'Select at least one SIM';
  else if (body.ids.some((id) => !Number.isInteger(id) || id <= 0)) errors.ids = 'Invalid SIM id';
  else if (body.ids.length > 500) errors.ids = 'At most 500 SIMs at a time';
  return errors;
}

// PATCH /sims/:id/block — { is_blocked, reason? }
function block(body) {
  return collect({
    is_blocked: typeof body.is_blocked !== 'boolean' ? 'is_blocked must be true or false' : null,
    reason: textError(body.reason, 255, 'Reason'),
  });
}

module.exports = { normalize, create, update, recharge, rechargeMany, block };
