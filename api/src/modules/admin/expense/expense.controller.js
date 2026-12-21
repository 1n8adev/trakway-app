// HTTP layer: read req, call expense.service, send response via utils/response.
const ApiError = require('../../../utils/ApiError');
const asyncHandler = require('../../../utils/asyncHandler');
const response = require('../../../utils/response');
const { getPagination } = require('../../../utils/pagination');
const expenseService = require('./expense.service');
const { FIELDS, CATEGORIES, CLAIM_STATUSES, isDate } = require('./expense.validation');

function parseId(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw ApiError.badRequest('Invalid expense id');
  return id;
}

const pick = (body) => ({
  ...Object.fromEntries(FIELDS.map((key) => [key, body[key] ?? null])),
  attachment: body.attachment,
  attachment_name: body.attachment_name,
  remove_attachment: body.remove_attachment,
});

// ?search=&category=&status=&from=&to= (spent_on, inclusive)
function parseFilters({ search, category, status, from, to }) {
  const errors = {};
  if (category && !CATEGORIES.includes(category)) errors.category = 'Unknown category';
  if (status && !CLAIM_STATUSES.includes(status)) errors.status = 'Unknown status';
  if (from && !isDate(from)) errors.from = 'Enter a valid date';
  if (to && !isDate(to)) errors.to = 'Enter a valid date';
  if (Object.keys(errors).length) throw ApiError.badRequest('Validation failed', errors);
  return {
    search: typeof search === 'string' ? search.trim() || undefined : undefined,
    category: category || undefined,
    status: status || undefined,
    from: from || undefined,
    to: to || undefined,
  };
}

const list = asyncHandler(async (req, res) => {
  const pagination = getPagination(req.query);
  const { items, total } = await expenseService.list(parseFilters(req.query), pagination, req.admin);
  response.paginated(res, items, { ...pagination, total });
});

const summary = asyncHandler(async (req, res) => {
  response.success(res, await expenseService.summary(parseFilters(req.query), req.admin));
});

const getById = asyncHandler(async (req, res) => {
  response.success(res, await expenseService.getById(parseId(req.params.id), req.admin));
});

// Streams the bill (admin token; never cached).
const attachment = asyncHandler(async (req, res) => {
  const file = await expenseService.attachment(parseId(req.params.id), req.admin);
  res.set('Cache-Control', 'private, no-store');
  res.set('Content-Disposition', `inline; filename="${file.name.replace(/[^\w.\- ]/g, '_')}"`);
  res.sendFile(file.path);
});

const create = asyncHandler(async (req, res) => {
  const expense = await expenseService.create(pick(req.body), req.admin);
  response.created(res, expense, expense.claim_status ? 'Expense sent for approval' : 'Expense added');
});

const update = asyncHandler(async (req, res) => {
  const expense = await expenseService.update(parseId(req.params.id), pick(req.body), req.admin);
  response.success(res, expense, expense.claim_status ? 'Expense sent for approval' : 'Expense updated');
});

const approve = asyncHandler(async (req, res) => {
  response.success(res, await expenseService.approve(parseId(req.params.id), req.body, req.admin), 'Expense approved');
});

const reject = asyncHandler(async (req, res) => {
  response.success(res, await expenseService.reject(parseId(req.params.id), req.body, req.admin), 'Expense rejected');
});

const reimburse = asyncHandler(async (req, res) => {
  response.success(res, await expenseService.reimburse(parseId(req.params.id), req.body, req.admin), 'Expense settled');
});

const remove = asyncHandler(async (req, res) => {
  await expenseService.remove(parseId(req.params.id), req.admin);
  response.success(res, null, 'Expense deleted');
});

module.exports = { list, summary, getById, attachment, create, update, approve, reject, reimburse, remove };
