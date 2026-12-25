// Request validators for activation requests (admin), used with middlewares/validate.

function normalize(req, res, next) {
  const body = { ...(req.body || {}) };
  if (typeof body.reason === 'string') body.reason = body.reason.trim();
  req.body = body;
  next();
}

// PATCH /activation-requests/:id/reject — { reason }
function reject(body) {
  if (!body.reason) return { reason: 'Reason is required' };
  if (typeof body.reason !== 'string' || body.reason.length > 500) return { reason: 'Reason must be at most 500 characters' };
  return {};
}

module.exports = { normalize, reject };
