// HTTP layer: read req, call role.service, send response via utils/response.
const ApiError = require('../../../utils/ApiError');
const asyncHandler = require('../../../utils/asyncHandler');
const response = require('../../../utils/response');
const roleService = require('./role.service');

function parseId(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw ApiError.badRequest('Invalid role id');
  return id;
}

const pick = ({ name, description, permissions }) => ({ name, description, permissions });

const modules = asyncHandler(async (req, res) => response.success(res, roleService.catalog()));
const list = asyncHandler(async (req, res) => response.success(res, await roleService.list()));
const getById = asyncHandler(async (req, res) => response.success(res, await roleService.getById(parseId(req.params.id))));

const create = asyncHandler(async (req, res) => {
  response.created(res, await roleService.create(req.admin, pick(req.body)), 'Role created');
});

const update = asyncHandler(async (req, res) => {
  response.success(res, await roleService.update(req.admin, parseId(req.params.id), pick(req.body)), 'Role updated');
});

const remove = asyncHandler(async (req, res) => {
  await roleService.remove(req.admin, parseId(req.params.id));
  response.success(res, null, 'Role deleted');
});

module.exports = { modules, list, getById, create, update, remove };
