const express = require('express');
const validate = require('../../../middlewares/validate');
const { formFields } = require('../../../middlewares/upload');
const v = require('./admin-user.validation');
const controller = require('./admin-user.controller');

// Mounted at /api/admin/admin-users (admin JWT + "admin_users" permission — see admin.routes.js).
const router = express.Router();
const body = [formFields(), v.normalize];

router.get('/', controller.list);
router.get('/:id', controller.getById);
router.post('/', ...body, validate(v.create), controller.create);
router.put('/:id', ...body, validate(v.update), controller.update);
router.patch('/:id/status', ...body, validate(v.status), controller.setStatus);
router.put('/:id/password', ...body, validate(v.password), controller.resetPassword);
router.patch('/:id/unlock', controller.unlock);
router.delete('/:id', controller.remove);

module.exports = router;
