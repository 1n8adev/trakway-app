// Request validators for devices (admin), used with middlewares/validate.
const { normalizeVehicle, vehicleError, monthsError } = require('../../../utils/device');

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const trimOrNull = (value) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};

function normalize(req, res, next) {
  const body = { ...(req.body || {}) };
  if (body.vehicle_number !== undefined) body.vehicle_number = normalizeVehicle(body.vehicle_number);
  for (const key of ['activated_on', 'note', 'notes']) {
    if (body[key] !== undefined) body[key] = trimOrNull(body[key]);
  }
  if (typeof body.months === 'string' && /^\d+$/.test(body.months)) body.months = Number(body.months);
  if (body.months === '' || body.months === null) delete body.months;
  if (body.is_active === 'true') body.is_active = true;
  if (body.is_active === 'false') body.is_active = false;
  req.body = body;
  next();
}

const dateError = (value) => {
  if (!value) return 'Activation date is required';
  if (!DATE_REGEX.test(value) || Number.isNaN(Date.parse(value))) return 'Activation date must be YYYY-MM-DD';
  return null;
};

const textError = (value, max, label) => (value !== undefined && value !== null
  && (typeof value !== 'string' || value.length > max) ? `${label} must be at most ${max} characters` : null);

function collect(checks) {
  return Object.fromEntries(Object.entries(checks).filter(([, message]) => message));
}

// PATCH /devices/:id/activate — { vehicle_number, activated_on, note? }
function activate(body) {
  return collect({
    vehicle_number: vehicleError(body.vehicle_number),
    activated_on: dateError(body.activated_on),
    note: textError(body.note, 500, 'Note'),
  });
}

// PATCH /devices/:id — { vehicle_number?, activated_on?, notes? }
function update(body) {
  if (['vehicle_number', 'activated_on', 'notes'].every((key) => body[key] === undefined)) {
    return { vehicle_number: 'Send vehicle_number, activated_on or notes' };
  }
  return collect({
    vehicle_number: body.vehicle_number !== undefined ? vehicleError(body.vehicle_number) : null,
    activated_on: body.activated_on !== undefined ? dateError(body.activated_on) : null,
    notes: textError(body.notes, 500, 'Notes'),
  });
}

// POST /devices/:id/renew — { months? (default: the device's plan), note? }
function renew(body) {
  return collect({
    months: body.months !== undefined ? monthsError(body.months) : null,
    note: textError(body.note, 500, 'Note'),
  });
}

// PATCH /devices/:id/status — { is_active, note? }
function status(body) {
  return collect({
    is_active: typeof body.is_active !== 'boolean' ? 'is_active must be true or false' : null,
    note: textError(body.note, 500, 'Note'),
  });
}

module.exports = { normalize, activate, update, renew, status };
