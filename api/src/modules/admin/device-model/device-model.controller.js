// HTTP layer: read req, call device-model.service, send response via utils/response.
const ApiError = require('../../../utils/ApiError');
const asyncHandler = require('../../../utils/asyncHandler');
const response = require('../../../utils/response');
const { getPagination } = require('../../../utils/pagination');
const deviceModelService = require('./device-model.service');
const { TEXT_FIELDS } = require('./device-model.validation');

function parseId(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw ApiError.badRequest('Invalid device model id');
  return id;
}

const pick = (body) => ({
  ...Object.fromEntries(TEXT_FIELDS.map((key) => [key, body[key] ?? null])),
  is_active: body.is_active,
});

// ?search=&status=active|inactive&page=&limit=
const list = asyncHandler(async (req, res) => {
  const pagination = getPagination(req.query);
  const { status, search } = req.query;
  const { items, total } = await deviceModelService.list({
    search: typeof search === 'string' ? search.trim() || undefined : undefined,
    isActive: status === 'active' ? true : status === 'inactive' ? false : undefined,
  }, pagination);
  response.paginated(res, items, { ...pagination, total });
});

// Every model, for the product form's dropdown.
const options = asyncHandler(async (req, res) => {
  response.success(res, await deviceModelService.options());
});

const getById = asyncHandler(async (req, res) => {
  response.success(res, await deviceModelService.getById(parseId(req.params.id)));
});

const create = asyncHandler(async (req, res) => {
  response.created(res, await deviceModelService.create(pick(req.body)), 'Device model added');
});

const update = asyncHandler(async (req, res) => {
  response.success(res, await deviceModelService.update(parseId(req.params.id), pick(req.body)), 'Device model updated');
});

const setStatus = asyncHandler(async (req, res) => {
  const model = await deviceModelService.setStatus(parseId(req.params.id), req.body.is_active);
  response.success(res, model, `Device model ${model.is_active ? 'activated' : 'deactivated'}`);
});

const remove = asyncHandler(async (req, res) => {
  await deviceModelService.remove(parseId(req.params.id));
  response.success(res, null, 'Device model deleted');
});

module.exports = { list, options, getById, create, update, setStatus, remove };
