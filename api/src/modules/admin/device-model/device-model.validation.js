// Request validators for device models, used with middlewares/validate.
const CODE_REGEX = /^[A-Za-z0-9][A-Za-z0-9_./-]*$/;
const TEXT_FIELDS = ['model_code', 'display_name', 'manufacturer', 'protocol'];
const LIMITS = { model_code: 60, display_name: 120, manufacturer: 100, protocol: 50 };

// Middleware: trims text fields; "" -> null.
function normalize(req, res, next) {
  const body = { ...(req.body || {}) };
  for (const key of TEXT_FIELDS) if (typeof body[key] === 'string') body[key] = body[key].trim() || null;
  req.body = body;
  next();
}

// { model_code, display_name, manufacturer?, protocol?, is_active? } — the whole model, same for create and update.
function deviceModel(body) {
  const errors = {};
  for (const key of TEXT_FIELDS) {
    const value = body[key];
    if (value === undefined || value === null) continue;
    if (typeof value !== 'string') errors[key] = 'Must be text';
    else if (value.length > LIMITS[key]) errors[key] = `At most ${LIMITS[key]} characters`;
  }
  if (!body.model_code) errors.model_code = 'Model code is required';
  else if (!errors.model_code && !CODE_REGEX.test(body.model_code)) {
    errors.model_code = 'Only letters, numbers, _ - . and / (no spaces)';
  }
  if (!body.display_name) errors.display_name = 'Display name is required';
  if (body.is_active !== undefined && typeof body.is_active !== 'boolean') errors.is_active = 'is_active must be true or false';
  return errors;
}

const status = (body) => (typeof body.is_active === 'boolean' ? {} : { is_active: 'is_active must be true or false' });

module.exports = { TEXT_FIELDS, normalize, deviceModel, status };
