const express = require('express');
const validate = require('../../../middlewares/validate');
const { formFields } = require('../../../middlewares/upload');
const roleValidation = require('./role.validation');
const roleController = require('./role.controller');

// Mounted at /api/admin/roles (admin JWT + "roles" permission — see admin.routes.js).
const router = express.Router();
const body = [formFields(), roleValidation.normalize, validate(roleValidation.save)];

router.get('/', roleController.list);
router.get('/modules', roleController.modules); // permission catalog for the role form; before /:id
router.get('/:id', roleController.getById);
router.post('/', ...body, roleController.create);
router.put('/:id', ...body, roleController.update);
router.delete('/:id', roleController.remove);

module.exports = router;
