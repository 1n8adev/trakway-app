const express = require('express');
const validate = require('../../../middlewares/validate');
const { formFields } = require('../../../middlewares/upload');
const requestValidation = require('./activation-request.validation');
const requestController = require('./activation-request.controller');

// Mounted at /api/admin/activation-requests (permission: devices — see admin.routes.js).
// Requests from the tracking platform to activate a device. Approving = activating the device on the Devices page
// (PATCH /api/admin/devices/:id/activate), which marks its pending requests activated.
const router = express.Router();

router.get('/', requestController.list);
router.get('/summary', requestController.summary); // before /:id
router.get('/feed', requestController.feed);
router.get('/:id', requestController.getById);
router.patch('/:id/reject', formFields(), requestValidation.normalize, validate(requestValidation.reject), requestController.reject);

module.exports = router;
