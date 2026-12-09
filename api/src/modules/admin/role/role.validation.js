// Request validators for admin roles, used with middlewares/validate.

function normalize(req, res, next) {
  const body = { ...(req.body || {}) };
  if (typeof body.name === 'string') body.name = body.name.trim().replace(/\s+/g, ' ');
  if (typeof body.description === 'string') body.description = body.description.trim() || null;
  if (typeof body.permissions === 'string') {
    try { body.permissions = JSON.parse(body.permissions); } catch { body.permissions = null; }
  }
  req.body = body;
  next();
}

// POST /roles and PUT /roles/:id — { name, description?, permissions: { module: [actions] } }
function save(body) {
  const errors = {};
  if (typeof body.name !== 'string' || !body.name) errors.name = 'Role name is required';
  else if (body.name.length > 60) errors.name = 'At most 60 characters';
  if (body.description !== undefined && body.description !== null
    && (typeof body.description !== 'string' || body.description.length > 255)) errors.description = 'At most 255 characters';
  if (!body.permissions || typeof body.permissions !== 'object' || Array.isArray(body.permissions)) {
    errors.permissions = 'permissions must be an object of module: [actions]';
  }
  return errors;
}

module.exports = { normalize, save };
