// HTTP layer: read req, call sim.service, send response via utils/response.
const ApiError = require('../../../utils/ApiError');
const asyncHandler = require('../../../utils/asyncHandler');
const response = require('../../../utils/response');
const { getPagination } = require('../../../utils/pagination');
const simService = require('./sim.service');

const SORTS = ['newest', 'recharge', 'sim_number'];

function parseId(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw ApiError.badRequest('Invalid SIM id');
  return id;
}

function oneOf(value, list, name) {
  if (!value) return undefined;
  if (!list.includes(value)) throw ApiError.badRequest(`${name} must be ${list.join(', ')}`);
  return value;
}

// ?search=&status=in_stock|in_use|blocked&recharge=not_recharged|active|expiring|expired&operator=&sort=&page=&limit=
const list = asyncHandler(async (req, res) => {
  const pagination = getPagination(req.query);
  const q = req.query;
  const { items, total } = await simService.list({
    search: q.search?.trim() || undefined,
    status: oneOf(q.status, simService.STATUSES, 'status'),
    recharge: oneOf(q.recharge, simService.RECHARGE_STATUSES, 'recharge'),
    operator: q.operator?.trim() || undefined,
  }, pagination, oneOf(q.sort, SORTS, 'sort'));
  response.paginated(res, items, { ...pagination, total });
});

const summary = asyncHandler(async (req, res) => {
  response.success(res, await simService.summary());
});

const getById = asyncHandler(async (req, res) => {
  response.success(res, await simService.getById(parseId(req.params.id)));
});

const create = asyncHandler(async (req, res) => {
  const { sim_numbers, mobile_numbers, operator, purchased_on, batch, recharge_expires_on, notes } = req.body;
  const result = await simService.createMany({ sim_numbers, mobile_numbers, operator, purchased_on, batch, recharge_expires_on, notes }, req.user?.id);
  response.created(res, result, `${result.created} SIM${result.created === 1 ? '' : 's'} added`);
});

const update = asyncHandler(async (req, res) => {
  const { sim_number, mobile_number, operator, purchased_on, batch, notes } = req.body;
  response.success(res, await simService.update(parseId(req.params.id), { sim_number, mobile_number, operator, purchased_on, batch, notes }, req.user?.id), 'SIM updated');
});

const recharge = asyncHandler(async (req, res) => {
  const { months, recharged_on, amount, reference, note } = req.body;
  const id = parseId(req.params.id);
  const result = await simService.recharge([id], { months, recharged_on, amount, reference, note }, req.user?.id);
  response.success(res, await simService.getById(id), `Recharged for ${result.label} — valid till ${result.items[0].recharge_expires_on}`);
});

const rechargeMany = asyncHandler(async (req, res) => {
  const { ids, months, recharged_on, amount, reference, note } = req.body;
  const result = await simService.recharge([...new Set(ids)], { months, recharged_on, amount, reference, note }, req.user?.id);
  response.success(res, result, `${result.recharged} SIM${result.recharged === 1 ? '' : 's'} recharged for ${result.label}`);
});

const block = asyncHandler(async (req, res) => {
  const { is_blocked, reason } = req.body;
  const sim = await simService.setBlocked(parseId(req.params.id), { is_blocked, reason }, req.user?.id);
  response.success(res, sim, sim.is_blocked ? 'SIM blocked' : 'SIM unblocked');
});

const remove = asyncHandler(async (req, res) => {
  await simService.remove(parseId(req.params.id));
  response.success(res, null, 'SIM deleted');
});

module.exports = { list, summary, getById, create, update, recharge, rechargeMany, block, remove };
