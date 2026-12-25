// HTTP layer: read req, call device.service, send response via utils/response.
const ApiError = require('../../../utils/ApiError');
const asyncHandler = require('../../../utils/asyncHandler');
const response = require('../../../utils/response');
const { getPagination } = require('../../../utils/pagination');
const deviceService = require('./device.service');

const SORTS = ['newest', 'expiry', 'activated'];

function parseId(value, label = 'device') {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw ApiError.badRequest(`Invalid ${label} id`);
  return id;
}

function oneOf(value, list, name) {
  if (!value) return undefined;
  if (!list.includes(value)) throw ApiError.badRequest(`${name} must be ${list.join(', ')}`);
  return value;
}

// ?search=&status=&product_id=&sort=newest|expiry|activated&page=&limit=
const list = asyncHandler(async (req, res) => {
  const pagination = getPagination(req.query);
  const q = req.query;
  const { items, total } = await deviceService.list({
    search: q.search?.trim() || undefined,
    status: oneOf(q.status, deviceService.STATUSES, 'status'),
    productId: q.product_id ? parseId(q.product_id, 'product') : undefined,
    requested: q.requested === 'true' || undefined, // ?requested=true: pending activation requests only
  }, pagination, oneOf(q.sort, SORTS, 'sort'));
  response.paginated(res, items, { ...pagination, total });
});

const summary = asyncHandler(async (req, res) => {
  response.success(res, await deviceService.summary());
});

const getById = asyncHandler(async (req, res) => {
  response.success(res, await deviceService.getById(parseId(req.params.id)));
});

const activate = asyncHandler(async (req, res) => {
  const { vehicle_number, activated_on, note } = req.body;
  const device = await deviceService.activate(parseId(req.params.id), { vehicle_number, activated_on, note }, req.user?.id);
  response.success(res, device, `Device activated — plan valid till ${device.expires_on}`);
});

const update = asyncHandler(async (req, res) => {
  const { vehicle_number, activated_on, notes } = req.body;
  response.success(res, await deviceService.update(parseId(req.params.id), { vehicle_number, activated_on, notes }, req.user?.id), 'Device updated');
});

const renew = asyncHandler(async (req, res) => {
  const device = await deviceService.renew(parseId(req.params.id), { months: req.body.months, note: req.body.note }, req.user?.id);
  response.success(res, device, `Plan renewed till ${device.expires_on}`);
});

const setStatus = asyncHandler(async (req, res) => {
  const { is_active, note } = req.body;
  const device = await deviceService.setStatus(parseId(req.params.id), { is_active, note }, req.user?.id);
  response.success(res, device, device.is_active ? 'Device reactivated' : 'Device deactivated');
});

module.exports = { list, summary, getById, activate, update, renew, setStatus };
