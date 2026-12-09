const express = require('express');
const validate = require('../../../middlewares/validate');
const { formFields } = require('../../../middlewares/upload');
const deviceValidation = require('./device.validation');
const deviceController = require('./device.controller');

// Mounted at /api/admin/devices (admin JWT required — see admin.routes.js).
// IMEIs are added on the order (PUT /api/admin/orders/:id/devices); this page activates and renews them.
const router = express.Router();
const body = [formFields(), deviceValidation.normalize];

router.get('/', deviceController.list);
router.get('/summary', deviceController.summary); // before /:id
router.get('/:id', deviceController.getById);
router.patch('/:id/activate', ...body, validate(deviceValidation.activate), deviceController.activate);
router.post('/:id/renew', ...body, validate(deviceValidation.renew), deviceController.renew);
router.patch('/:id/status', ...body, validate(deviceValidation.status), deviceController.setStatus);
router.patch('/:id', ...body, validate(deviceValidation.update), deviceController.update);

module.exports = router;
