const express = require('express');
const validate = require('../../../middlewares/validate');
const { formFields } = require('../../../middlewares/upload');
const orderValidation = require('./order.validation');
const orderController = require('./order.controller');

// Mounted at /api/admin/orders (admin JWT required — see admin.routes.js).
const router = express.Router();
const body = [formFields(), orderValidation.normalize];

router.get('/', orderController.list);
router.get('/summary', orderController.summary); // before /:id
router.get('/:id', orderController.getById);
router.get('/:id/invoice', orderController.invoice);
router.put('/:id/devices', orderValidation.normalizeDevices, validate(orderValidation.devices), orderController.saveDevices);
router.put('/:id/sims', orderValidation.normalizeSims, validate(orderValidation.sims), orderController.saveSims);
router.patch('/:id/status', ...body, validate(orderValidation.status), orderController.setStatus);
router.post('/:id/refund', orderController.refund); // Razorpay refund (cancelled / returned online orders)
router.post('/:id/refund-record', formFields(), orderValidation.normalizeReturn, validate(orderValidation.refundRecord), orderController.recordRefund);
router.post('/:id/return', formFields(), orderValidation.normalizeReturn, validate(orderValidation.returnRequest), orderController.startReturn);
router.patch('/:id/return/receive', orderController.receiveReturn);
router.patch('/:id/return/reject', formFields(), orderValidation.normalizeReturn, validate(orderValidation.returnReject), orderController.rejectReturn);
router.post('/:id/sync-payment', orderController.syncPayment);
router.patch('/:id', ...body, validate(orderValidation.update), orderController.update);

module.exports = router;
