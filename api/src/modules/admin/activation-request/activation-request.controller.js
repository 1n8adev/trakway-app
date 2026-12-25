// HTTP layer: read req, call activation-request.service, send response via utils/response.
const ApiError = require('../../../utils/ApiError');
const asyncHandler = require('../../../utils/asyncHandler');
const response = require('../../../utils/response');
const { getPagination } = require('../../../utils/pagination');
const requestService = require('../../activation-request/activation-request.service');

function parseId(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw ApiError.badRequest('Invalid activation request id');
  return id;
}

// ?status=pending|activated|rejected&search=&page=&limit=
const list = asyncHandler(async (req, res) => {
  const pagination = getPagination(req.query);
  const { status, search } = req.query;
  if (status && !requestService.STATUSES.includes(status)) {
    throw ApiError.badRequest(`status must be ${requestService.STATUSES.join(', ')}`);
  }
  const { items, total } = await requestService.list({ status: status || undefined, search: search?.trim() || undefined }, pagination);
  response.paginated(res, items, { ...pagination, total });
});

// { pending, activated, rejected }
const summary = asyncHandler(async (req, res) => {
  response.success(res, await requestService.summary());
});

// ?after_id= → { pending, latest_id, items } (pending requests newer than after_id, for pop-ups)
const feed = asyncHandler(async (req, res) => {
  const afterId = req.query.after_id === undefined || req.query.after_id === '' ? null : Number(req.query.after_id);
  if (afterId !== null && (!Number.isInteger(afterId) || afterId < 0)) throw ApiError.badRequest('after_id must be a number');
  res.set('Cache-Control', 'no-store');
  response.success(res, await requestService.feed(afterId));
});

const getById = asyncHandler(async (req, res) => {
  response.success(res, await requestService.getById(parseId(req.params.id)));
});

const reject = asyncHandler(async (req, res) => {
  response.success(res, await requestService.reject(parseId(req.params.id), req.user?.id, req.body.reason), 'Request rejected');
});

module.exports = { list, summary, feed, getById, reject };
