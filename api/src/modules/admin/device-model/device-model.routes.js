const express = require('express');
const validate = require('../../../middlewares/validate');
const deviceModelValidation = require('./device-model.validation');
const deviceModelController = require('./device-model.controller');

// Mounted at /api/admin/device-models (admin JWT + "device_models" permission — see admin.routes.js). JSON bodies.
const router = express.Router();
const body = [deviceModelValidation.normalize, validate(deviceModelValidation.deviceModel)];

router.get('/', deviceModelController.list);
router.get('/options', deviceModelController.options);
router.get('/:id', deviceModelController.getById);
router.post('/', ...body, deviceModelController.create);
router.put('/:id', ...body, deviceModelController.update);
router.patch('/:id/status', validate(deviceModelValidation.status), deviceModelController.setStatus);
router.delete('/:id', deviceModelController.remove);

module.exports = router;
