// Business logic for expenses. Throws ApiError on rule violations.
// Super Admins work with every expense; other admins only with the ones they added.
// Claims (paid_from 'personal'): pending -> approved -> reimbursed, or rejected. Editing a rejected claim sends it
// for approval again; once approved it can't be edited.
const ApiError = require('../../../utils/ApiError');
const { privateFilePath, removePrivateFile } = require('../../../utils/file');
const expenseRepository = require('./expense.repository');
const { todayIst } = require('./expense.validation');

const CHANGED = 'This expense was changed meanwhile. Reload the page and check it again.';
const OPEN = [null, 'pending', 'rejected'];

const ownerId = (admin) => (admin.is_super ? undefined : admin.id);
const isOpen = (expense) => OPEN.includes(expense.claim_status);

// The storage key is never sent to the client; the bill is read through GET /:id/attachment.
function format({ attachment, created_by: createdBy, ...expense }, admin) {
  return {
    ...expense,
    has_attachment: Boolean(attachment),
    is_mine: createdBy === admin.id,
    can_edit: isOpen(expense),
    can_delete: admin.is_super || isOpen(expense),
  };
}

async function getOrFail(id, admin) {
  const expense = await expenseRepository.findById(id);
  // Someone else's expense looks the same as a missing one.
  if (!expense || (!admin.is_super && expense.created_by !== admin.id)) throw ApiError.notFound('Expense not found');
  return expense;
}

const getById = async (id, admin) => format(await getOrFail(id, admin), admin);

async function list(filters, pagination, admin) {
  const { items, total } = await expenseRepository.findAll({ ...filters, ownerId: ownerId(admin) }, pagination);
  return { items: items.map((item) => format(item, admin)), total };
}

// Totals per currency ({ INR, USD }). Claims count as spent once approved; `filtered` follows the status filter
// when one is given. `waiting` = claims to approve, `to_pay` = approved but not paid back yet.
async function summary(filters, admin) {
  const own = { ownerId: ownerId(admin) };
  const [filtered, thisMonth, waiting, toPay] = await Promise.all([
    expenseRepository.totals({ ...filters, ...own, counted: !filters.status }),
    expenseRepository.totals({ ...own, from: `${todayIst().slice(0, 7)}-01`, counted: true }),
    expenseRepository.totals({ ...own, status: 'pending' }),
    expenseRepository.totals({ ...own, status: 'approved' }),
  ]);
  return { filtered, this_month: thisMonth, waiting, to_pay: toPay };
}

const billNeeded = () => ApiError.badRequest('Validation failed', { attachment: 'Upload the bill to get the money back' });

async function create({ remove_attachment: _, ...data }, admin) {
  const personal = data.paid_from === 'personal';
  if (personal && !data.attachment) throw billNeeded();
  const id = await expenseRepository.create({
    ...data,
    claim_status: personal ? 'pending' : null,
    created_by: admin.id,
    created_by_name: admin.name.slice(0, 100),
  });
  return getById(id, admin);
}

// A new bill replaces the stored one; remove_attachment clears it.
async function update(id, { attachment, attachment_name: name, remove_attachment: removeFile, ...data }, admin) {
  const existing = await getOrFail(id, admin);
  if (!isOpen(existing)) throw ApiError.conflict('This expense is already approved, so it can’t be edited');
  const personal = data.paid_from === 'personal';
  const replaced = Boolean(attachment) || removeFile;
  if (personal && !attachment && (removeFile || !existing.attachment)) throw billNeeded();

  const changes = { ...data, claim_status: personal ? 'pending' : null, decided_by: null, decided_at: null, reject_reason: null };
  if (replaced) Object.assign(changes, { attachment: attachment ?? null, attachment_name: name ?? null });
  if (!(await expenseRepository.update(id, changes, existing))) throw ApiError.conflict(CHANGED);
  if (replaced && existing.attachment) removePrivateFile(existing.attachment);
  return getById(id, admin);
}

// Moves a claim on, only from one of the `from` states and only with the amount the Super Admin saw.
async function decide(id, from, { amount, currency }, changes, admin) {
  const existing = await getOrFail(id, admin);
  if (!existing.claim_status) throw ApiError.conflict('Trakway paid this one directly, so there is nothing to approve or settle');
  if (!from.includes(existing.claim_status)) throw ApiError.conflict(`This expense is already ${existing.claim_status === 'reimbursed' ? 'settled' : existing.claim_status}`);
  if (!(await expenseRepository.decide(id, from, { amount, currency }, changes))) throw ApiError.conflict(CHANGED);
  return getById(id, admin);
}

const decision = (admin) => ({ decided_by: admin.id, decided_at: new Date() });

const approve = (id, body, admin) => decide(id, ['pending'], body, { claim_status: 'approved', ...decision(admin) }, admin);

const reject = (id, body, admin) =>
  decide(id, ['pending', 'approved'], body, { claim_status: 'rejected', reject_reason: body.reason.trim(), ...decision(admin) }, admin);

// Records the money given back. Paying a claim that is still waiting approves it too.
async function reimburse(id, body, admin) {
  const existing = await getOrFail(id, admin);
  return decide(id, [existing.claim_status === 'pending' ? 'pending' : 'approved'], body, {
    claim_status: 'reimbursed',
    reimbursed_on: body.paid_on,
    reimbursed_method: body.method,
    reimbursed_reference: body.reference?.trim() || null,
    reimbursed_by: admin.id,
    ...(existing.claim_status === 'pending' ? decision(admin) : {}),
  }, admin);
}

async function remove(id, admin) {
  const existing = await getOrFail(id, admin);
  if (!admin.is_super && !isOpen(existing)) throw ApiError.conflict('This expense is already approved, so only a Super Admin can delete it');
  if (!(await expenseRepository.remove(id, existing.claim_status))) throw ApiError.conflict(CHANGED);
  if (existing.attachment) removePrivateFile(existing.attachment);
}

async function attachment(id, admin) {
  const expense = await getOrFail(id, admin);
  const path = privateFilePath(expense.attachment);
  if (!path) throw ApiError.notFound('No bill uploaded for this expense');
  return { path, name: expense.attachment_name || `expense-${id}${path.slice(path.lastIndexOf('.'))}` };
}

module.exports = { list, summary, getById, create, update, approve, reject, reimburse, remove, attachment };
