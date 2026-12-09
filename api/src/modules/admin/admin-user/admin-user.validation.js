// Request validators for admin users, used with middlewares/validate. Password strength: service (utils/passwordPolicy).
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalize(req, res, next) {
  const body = { ...(req.body || {}) };
  if (typeof body.name === 'string') body.name = body.name.trim().replace(/\s+/g, ' ');
  if (typeof body.email === 'string') body.email = body.email.trim().toLowerCase();
  if (body.role_id !== undefined && body.role_id !== null && body.role_id !== '') body.role_id = Number(body.role_id);
  if (body.is_active === 'true') body.is_active = true;
  if (body.is_active === 'false') body.is_active = false;
  req.body = body;
  next();
}

function profile(body) {
  const errors = {};
  if (typeof body.name !== 'string' || !body.name) errors.name = 'Name is required';
  else if (body.name.length > 100) errors.name = 'At most 100 characters';
  if (typeof body.email !== 'string' || !EMAIL_REGEX.test(body.email)) errors.email = 'Enter a valid email';
  else if (body.email.length > 255) errors.email = 'At most 255 characters';
  if (!Number.isInteger(body.role_id) || body.role_id <= 0) errors.role_id = 'Select a role';
  return errors;
}

// POST /admin-users — { name, email, password, role_id, is_active? }
function create(body) {
  const errors = profile(body);
  if (typeof body.password !== 'string' || !body.password) errors.password = 'Password is required';
  if (body.is_active !== undefined && typeof body.is_active !== 'boolean') errors.is_active = 'is_active must be true or false';
  return errors;
}

// PUT /admin-users/:id — { name, email, role_id }
const update = profile;

// PATCH /admin-users/:id/status — { is_active }
const status = (body) => (typeof body.is_active === 'boolean' ? {} : { is_active: 'is_active must be true or false' });

// PUT /admin-users/:id/password — { password }
const password = (body) => (typeof body.password === 'string' && body.password ? {} : { password: 'Password is required' });

module.exports = { normalize, create, update, status, password };
