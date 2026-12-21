const express = require('express');
const ApiError = require('../../../utils/ApiError');
const validate = require('../../../middlewares/validate');
const { documentUpload } = require('../../../middlewares/upload');
const expenseValidation = require('./expense.validation');
const expenseController = require('./expense.controller');

// Mounted at /api/admin/expenses (admin JWT + "expenses" permission — see admin.routes.js).
// Super Admins see every expense; everyone else only their own.
// Create / update accept JSON or multipart/form-data (bill in `attachment`).
const router = express.Router();
const body = [documentUpload('expenses', 'attachment', { maxMb: 10 }), expenseValidation.normalize, validate(expenseValidation.expense)];

const superOnly = (req, res, next) =>
  next(req.admin.is_super ? undefined : ApiError.forbidden('Only a Super Admin can approve, reject or settle expenses'));

router.get('/', expenseController.list);
router.get('/summary', expenseController.summary);
router.get('/:id', expenseController.getById);
router.get('/:id/attachment', expenseController.attachment);
router.post('/', ...body, expenseController.create);
router.put('/:id', ...body, expenseController.update);
router.patch('/:id/approve', superOnly, validate(expenseValidation.approve), expenseController.approve);
router.patch('/:id/reject', superOnly, validate(expenseValidation.reject), expenseController.reject);
router.patch('/:id/reimburse', superOnly, validate(expenseValidation.reimburse), expenseController.reimburse);
router.delete('/:id', expenseController.remove);

module.exports = router;
