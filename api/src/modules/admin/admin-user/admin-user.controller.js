// HTTP layer: read req, call admin-user.service, send response via utils/response.
const ApiError = require('../../../utils/ApiError');
const asyncHandler = require('../../../utils/asyncHandler');
const response = require('../../../utils/response');
const { getPagination } = require('../../../utils/pagination');
const service = require('./admin-user.service');

function parseId(value, label = 'admin user') {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw ApiError.badRequest(`Invalid ${label} id`);
  return id;
}

// ?search=&role_id=&status=active|inactive&page=&limit=
const list = asyncHandler(async (req, res) => {
  const pagination = getPagination(req.query);
  const q = req.query;
  if (q.status && !['active', 'inactive'].includes(q.status)) throw ApiError.badRequest('status must be active, inactive');
  const { items, total } = await service.list({
    search: q.search?.trim() || undefined,
    roleId: q.role_id ? parseId(q.role_id, 'role') : undefined,
    status: q.status || undefined,
  }, pagination);
  response.paginated(res, items, { ...pagination, total });
});

const getById = asyncHandler(async (req, res) => response.success(res, await service.getById(parseId(req.params.id))));

const create = asyncHandler(async (req, res) => {
  const { name, email, password, role_id, is_active } = req.body;
  response.created(res, await service.create(req.admin, { name, email, password, role_id, is_active }), 'Admin user created');
});

const update = asyncHandler(async (req, res) => {
  const { name, email, role_id } = req.body;
  response.success(res, await service.update(req.admin, parseId(req.params.id), { name, email, role_id }), 'Admin user updated');
});

const setStatus = asyncHandler(async (req, res) => {
  const user = await service.setStatus(req.admin, parseId(req.params.id), req.body.is_active);
  response.success(res, user, user.is_active ? 'Account enabled' : 'Account disabled and signed out');
});

const resetPassword = asyncHandler(async (req, res) => {
  response.success(res, await service.resetPassword(req.admin, parseId(req.params.id), req.body.password), 'Password reset. The user has been signed out.');
});

const unlock = asyncHandler(async (req, res) => {
  response.success(res, await service.unlock(req.admin, parseId(req.params.id)), 'Account unlocked');
});

const remove = asyncHandler(async (req, res) => {
  await service.remove(req.admin, parseId(req.params.id));
  response.success(res, null, 'Admin user deleted');
});

module.exports = { list, getById, create, update, setStatus, resetPassword, unlock, remove };
