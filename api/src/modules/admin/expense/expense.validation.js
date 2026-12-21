// Request validators for expenses, used with middlewares/validate.
const { toBool } = require('../../../utils/formData');

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const TWO_DECIMALS = /^\d+(\.\d{1,2})?$/;
const MAX_AMOUNT = 9999999999.99;
const FIELDS = ['spent_on', 'title', 'category', 'amount', 'currency', 'method', 'notes', 'paid_from'];
const CATEGORIES = ['hosting_software', 'marketing', 'printing', 'office', 'salary', 'travel', 'courier', 'other'];
const CURRENCIES = ['INR', 'USD'];
const METHODS = ['card', 'upi', 'bank_transfer', 'cash', 'other'];
const REIMBURSE_METHODS = ['upi', 'bank_transfer', 'cash', 'other'];
const PAID_FROM = ['company', 'personal'];
const CLAIM_STATUSES = ['pending', 'approved', 'rejected', 'reimbursed'];
const LIMITS = { title: 150, notes: 1000, reason: 500, reference: 100 };

function isDate(value) {
  if (typeof value !== 'string' || !DATE_REGEX.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// Today in India as YYYY-MM-DD.
const todayIst = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);

// Middleware: trims text fields; "" -> null; currency defaults to INR; the uploaded bill goes onto
// body.attachment / attachment_name (never accepted from the client).
function normalize(req, res, next) {
  const body = { ...(req.body || {}) };
  for (const key of FIELDS) if (typeof body[key] === 'string') body[key] = body[key].trim() || null;
  body.currency = body.currency ?? 'INR';
  body.remove_attachment = toBool(body.remove_attachment) === true;
  delete body.attachment;
  delete body.attachment_name;
  if (req.file) {
    body.attachment = req.file.privatePath;
    body.attachment_name = req.file.originalname.slice(0, 255);
  }
  req.body = body;
  next();
}

function dateError(value) {
  if (!isDate(value)) return 'Enter a valid date';
  return value > todayIst() ? 'Date cannot be in the future' : null;
}

// The whole expense — same for create and update.
function expense(body) {
  const errors = {};
  const spentOn = dateError(body.spent_on);
  if (spentOn) errors.spent_on = spentOn;
  if (typeof body.title !== 'string') errors.title = 'Enter what the expense was for';
  else if (body.title.length > LIMITS.title) errors.title = `At most ${LIMITS.title} characters`;
  if (!CATEGORIES.includes(body.category)) errors.category = 'Select a category';
  const amount = ['string', 'number'].includes(typeof body.amount) ? Number(body.amount) : NaN;
  if (!(amount > 0) || amount > MAX_AMOUNT) errors.amount = 'Enter an amount more than 0';
  else if (!TWO_DECIMALS.test(String(body.amount))) errors.amount = 'At most 2 decimals';
  if (!CURRENCIES.includes(body.currency)) errors.currency = 'Currency must be INR or USD';
  if (!METHODS.includes(body.method)) errors.method = 'Select a payment method';
  if (!PAID_FROM.includes(body.paid_from)) errors.paid_from = 'Select whose money was used';
  if (body.notes !== null && body.notes !== undefined && (typeof body.notes !== 'string' || body.notes.length > LIMITS.notes)) {
    errors.notes = `At most ${LIMITS.notes} characters`;
  }
  return errors;
}

// Decisions carry the amount and currency the Super Admin was looking at, so an edit made meanwhile isn't
// approved or paid by mistake.
function seen(body) {
  const errors = {};
  if (typeof body.amount !== 'number' || !(body.amount > 0)) errors.amount = 'Amount is required';
  if (!CURRENCIES.includes(body.currency)) errors.currency = 'Currency is required';
  return errors;
}

const approve = seen;

function reject(body) {
  const errors = seen(body);
  if (typeof body.reason !== 'string' || !body.reason.trim()) errors.reason = 'Enter the reason';
  else if (body.reason.trim().length > LIMITS.reason) errors.reason = `At most ${LIMITS.reason} characters`;
  return errors;
}

// { paid_on, method, reference? }
function reimburse(body) {
  const errors = seen(body);
  const paidOn = dateError(body.paid_on);
  if (paidOn) errors.paid_on = paidOn;
  if (!REIMBURSE_METHODS.includes(body.method)) errors.method = 'Select a payment method';
  const { reference } = body;
  if (reference !== undefined && reference !== null && typeof reference !== 'string') errors.reference = 'Enter a valid reference';
  else if (reference?.trim().length > LIMITS.reference) errors.reference = `At most ${LIMITS.reference} characters`;
  return errors;
}

module.exports = { FIELDS, CATEGORIES, CLAIM_STATUSES, isDate, todayIst, normalize, expense, approve, reject, reimburse };
