// Business logic for admin roles. Throws ApiError on rule violations.
//
// Privilege rule: an admin who isn't a Super Admin can only grant permissions they have themselves,
// and can't change their own role — so nobody can raise their own access.
const ApiError = require('../../../utils/ApiError');
const { MODULES, cleanPermissions, fullPermissions } = require('../../../constants/adminPermissions');
const roleRepository = require('./role.repository');

const format = (role) => ({ ...role, permissions: role.is_system ? fullPermissions() : role.permissions });

// Permissions in `wanted` that `admin` doesn't hold: ["Products: delete", ...].
function beyondOwn(admin, wanted) {
  if (admin.is_super) return [];
  const missing = [];
  for (const [module, actions] of Object.entries(wanted)) {
    for (const action of actions) {
      if (!admin.permissions[module]?.includes(action)) {
        missing.push(`${MODULES.find((m) => m.key === module)?.label || module}: ${action}`);
      }
    }
  }
  return missing;
}

async function getOrFail(id) {
  const role = await roleRepository.findById(id);
  if (!role) throw ApiError.notFound('Role not found');
  return role;
}

const catalog = () => MODULES;

async function list() {
  return (await roleRepository.findAll()).map(format);
}

async function getById(id) {
  return format(await getOrFail(id));
}

async function checkWrite(admin, { name, permissions }, exceptId = null) {
  if (await roleRepository.nameTaken(name, exceptId)) {
    throw ApiError.conflict('A role with this name already exists', { name: 'Already used' });
  }
  const missing = beyondOwn(admin, permissions);
  if (missing.length) {
    throw ApiError.forbidden(`You can only grant permissions you have yourself. Not allowed: ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? '…' : ''}`);
  }
}

async function create(admin, body) {
  const data = { name: body.name, description: body.description ?? null, permissions: cleanPermissions(body.permissions) };
  await checkWrite(admin, data);
  return getById(await roleRepository.create(data));
}

async function update(admin, id, body) {
  const role = await getOrFail(id);
  if (role.is_system) throw ApiError.forbidden('The Super Admin role always has full access and can\'t be changed');
  if (!admin.is_super && admin.role.id === id) throw ApiError.forbidden('You can\'t change your own role');
  const data = { name: body.name, description: body.description ?? null, permissions: cleanPermissions(body.permissions) };
  await checkWrite(admin, data, id);
  await roleRepository.update(id, data);
  return getById(id);
}

async function remove(admin, id) {
  const role = await getOrFail(id);
  if (role.is_system) throw ApiError.forbidden('The Super Admin role can\'t be deleted');
  if (role.user_count > 0) {
    throw ApiError.conflict(`${role.user_count} admin user${role.user_count === 1 ? ' has' : 's have'} this role. Move them to another role first.`);
  }
  if (!admin.is_super && admin.role.id === id) throw ApiError.forbidden('You can\'t delete your own role');
  await roleRepository.remove(id);
}

module.exports = { catalog, list, getById, create, update, remove, beyondOwn };
