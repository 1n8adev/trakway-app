// Business logic for device models. Throws ApiError on rule violations.
const ApiError = require('../../../utils/ApiError');
const deviceModelRepository = require('./device-model.repository');

const IN_USE = 'This model is mapped to products. Change those products first, or deactivate the model instead.';

function mapDbError(err) {
  if (err.code === '23505' && err.constraint === 'device_models_code_unique') {
    return ApiError.conflict('This model code already exists', { model_code: 'This model code already exists' });
  }
  return err;
}

const list = (filters, pagination) => deviceModelRepository.findAll(filters, pagination);
const options = () => deviceModelRepository.findOptions();

async function getById(id) {
  const model = await deviceModelRepository.findById(id);
  if (!model) throw ApiError.notFound('Device model not found');
  return model;
}

async function create({ is_active: isActive = true, ...data }) {
  const id = await deviceModelRepository.create({ ...data, is_active: isActive }).catch((err) => {
    throw mapDbError(err);
  });
  return getById(id);
}

async function update(id, { is_active: isActive, ...data }) {
  const changes = isActive === undefined ? data : { ...data, is_active: isActive };
  await deviceModelRepository.update(id, changes).catch((err) => {
    throw mapDbError(err);
  });
  return getById(id); // 404 if missing
}

// An inactive model stays on the products that have it, but can't be picked for others.
async function setStatus(id, isActive) {
  await deviceModelRepository.update(id, { is_active: isActive });
  return getById(id);
}

async function remove(id) {
  const model = await getById(id);
  if (model.products.length) throw ApiError.conflict(IN_USE);
  await deviceModelRepository.remove(id).catch((err) => {
    throw err.code === '23503' || err.code === '23001' ? ApiError.conflict(IN_USE) : err; // mapped just now
  });
}

module.exports = { list, options, getById, create, update, setStatus, remove };
