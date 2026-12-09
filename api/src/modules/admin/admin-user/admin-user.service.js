// Business logic for admin panel users. Throws ApiError on rule violations.
//
// Safety rules:
//  - nobody can change their own role, disable or delete themselves (use My Account to change your password);
//  - there is always at least one active Super Admin;
//  - only a Super Admin can give the Super Admin role or manage a Super Admin account;
//  - others can only give roles whose permissions they hold themselves (no raising access).
const ApiError = require('../../../utils/ApiError');
const password = require('../../../utils/password');
const { passwordProblem } = require('../../../utils/passwordPolicy');
const roleService = require('../role/role.service');
const repo = require('./admin-user.repository');

function format({ role_id: id, role_name: name, role_is_system: isSystem, ...user }) {
  return { ...user, role: { id, name, is_system: isSystem } };
}

async function getOrFail(id) {
  const user = await repo.findById(id);
  if (!user) throw ApiError.notFound('Admin user not found');
  return user;
}

async function list(filters, pagination) {
  const { items, total } = await repo.findAll(filters, pagination);
  return { items: items.map(format), total };
}

async function getById(id) {
  return format(await getOrFail(id));
}

// The role exists and the acting admin may give it.
async function checkRole(actor, roleId) {
  const role = await repo.findRole(roleId);
  if (!role) throw ApiError.badRequest('Select a role', { role_id: 'Select a role' });
  if (role.is_system && !actor.is_super) {
    throw ApiError.forbidden('Only a Super Admin can give the Super Admin role', { role_id: 'Not allowed' });
  }
  if (!role.is_system && roleService.beyondOwn(actor, role.permissions || {}).length) {
    throw ApiError.forbidden('This role has permissions you don\'t have, so you can\'t give it', { role_id: 'Not allowed' });
  }
  return role;
}

function checkTarget(actor, target) {
  if (target.role_is_system && !actor.is_super) throw ApiError.forbidden('Only a Super Admin can manage a Super Admin account');
}

async function checkEmail(email, exceptId = null) {
  if (await repo.emailTaken(email, exceptId)) throw ApiError.conflict('This email is already used by another admin', { email: 'Already used' });
}

function checkPassword(plain, user) {
  const problem = passwordProblem(plain, user);
  if (problem) throw ApiError.badRequest(problem, { password: problem });
}

async function create(actor, { name, email, password: plain, role_id: roleId, is_active: isActive = true }) {
  await checkEmail(email);
  await checkRole(actor, roleId);
  checkPassword(plain, { email, name });
  const id = await repo.create({ name, email, passwordHash: await password.hash(plain), roleId, isActive, createdBy: actor.id });
  return getById(id);
}

async function update(actor, id, { name, email, role_id: roleId }) {
  const target = await getOrFail(id);
  checkTarget(actor, target);
  await checkEmail(email, id);
  if (roleId !== target.role_id) {
    if (actor.id === id) throw ApiError.forbidden('You can\'t change your own role', { role_id: 'Not allowed' });
    const role = await checkRole(actor, roleId);
    if (target.role_is_system && !role.is_system && target.is_active && !(await repo.countOtherActiveSupers(id))) {
      throw ApiError.conflict('This is the only active Super Admin. Make someone else a Super Admin first.', { role_id: 'Not allowed' });
    }
  }
  await repo.update(id, { name, email, roleId });
  return getById(id);
}

async function setStatus(actor, id, isActive) {
  const target = await getOrFail(id);
  checkTarget(actor, target);
  if (actor.id === id) throw ApiError.forbidden('You can\'t disable your own account');
  if (!isActive && target.role_is_system && !(await repo.countOtherActiveSupers(id))) {
    throw ApiError.conflict('This is the only active Super Admin and can\'t be disabled');
  }
  await repo.setActive(id, isActive);
  return getById(id);
}

// Sets a new password for another admin (they're signed out everywhere). Your own: use My Account.
async function resetPassword(actor, id, plain) {
  const target = await getOrFail(id);
  checkTarget(actor, target);
  if (actor.id === id) throw ApiError.badRequest('Change your own password from My Account (it asks for your current password)');
  checkPassword(plain, target);
  await repo.setPassword(id, await password.hash(plain));
  return getById(id);
}

async function unlock(actor, id) {
  const target = await getOrFail(id);
  checkTarget(actor, target);
  await repo.unlock(id);
  return getById(id);
}

async function remove(actor, id) {
  const target = await getOrFail(id);
  checkTarget(actor, target);
  if (actor.id === id) throw ApiError.forbidden('You can\'t delete your own account');
  if (target.role_is_system && target.is_active && !(await repo.countOtherActiveSupers(id))) {
    throw ApiError.conflict('This is the only active Super Admin and can\'t be deleted');
  }
  await repo.remove(id);
}

module.exports = { list, getById, create, update, setStatus, resetPassword, unlock, remove };
