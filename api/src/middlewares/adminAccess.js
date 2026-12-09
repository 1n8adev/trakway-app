// Admin panel access control. Use after authenticate + authorize('admin'):
//   loadAdmin  — re-reads the admin + role on every request, so a disabled account, a password change
//                (token_version) or a role change takes effect immediately, not when the JWT expires.
//   can(module) — checks the role's permission for the mounted module; the HTTP method picks the action.
const ApiError = require('../utils/ApiError');
const db = require('../config/db');
const { MODULE_MAP, fullPermissions } = require('../constants/adminPermissions');

async function findAdminWithRole(id) {
  const { rows } = await db.query(
    `SELECT u.id, u.name, u.email, u.is_active, u.token_version,
       r.id AS role_id, r.name AS role_name, r.is_system, r.permissions
     FROM admin_users u JOIN admin_roles r ON r.id = u.role_id
     WHERE u.id = $1`,
    [id],
  );
  return rows[0] || null;
}

// Shape shared by req.admin and GET /auth/me.
function toAccess(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: { id: row.role_id, name: row.role_name, is_system: row.is_system },
    is_super: row.is_system,
    permissions: row.is_system ? fullPermissions() : (row.permissions || {}),
  };
}

async function loadAdmin(req, res, next) {
  try {
    const row = await findAdminWithRole(req.user?.id);
    if (!row || !row.is_active || (req.user.tv ?? 0) !== row.token_version) {
      return next(ApiError.unauthorized('Your session has ended. Please sign in again.'));
    }
    req.admin = toAccess(row);
    return next();
  } catch (err) {
    return next(err);
  }
}

const METHOD_ACTION = { GET: 'view', HEAD: 'view', POST: 'create', PUT: 'edit', PATCH: 'edit', DELETE: 'delete' };

const hasPermission = (admin, module, action) => admin.is_super || !!admin.permissions[module]?.includes(action);

// can('products') — options:
//   methods:      override the action per method, e.g. { POST: 'edit' } for modules whose POSTs are actions
//   viewWith:     other modules whose "view" also allows reading this one (lookups other pages need)
//   open:         path prefixes (relative to the mount point) any signed-in admin may GET (dropdown data)
function can(module, { methods = {}, viewWith = [], open = [] } = {}) {
  const label = MODULE_MAP.get(module)?.label || module;
  return (req, res, next) => {
    const action = methods[req.method] || METHOD_ACTION[req.method] || 'edit';
    const admin = req.admin;
    if (!admin) return next(ApiError.unauthorized());
    if (hasPermission(admin, module, action)) return next();
    if (action === 'view') {
      if (open.some((prefix) => req.path === prefix || req.path.startsWith(`${prefix}/`))) return next();
      if (viewWith.some((other) => hasPermission(admin, other, 'view'))) return next();
    }
    return next(ApiError.forbidden(`You don't have permission to ${action} ${label}. Ask a Super Admin for access.`));
  };
}

module.exports = { loadAdmin, can, hasPermission, findAdminWithRole, toAccess };
