const express = require('express');
const validate = require('../../../middlewares/validate');
const { formFields } = require('../../../middlewares/upload');
const requireCustomer = require('../../../middlewares/requireCustomer');
const orderValidation = require('./order.validation');
const orderController = require('./order.controller');

// Checkout (mounted at /api/checkout) and customer orders (mounted at /api/orders) — logged-in customers only.
const body = [formFields(), orderValidation.normalize];

const checkoutRouter = express.Router();
checkoutRouter.use(...requireCustomer);
checkoutRouter.post('/summary', ...body, validate(orderValidation.summary), orderController.summary);

const ordersRouter = express.Router();
ordersRouter.use(...requireCustomer);
ordersRouter.post('/', ...body, validate(orderValidation.place), orderController.place);
ordersRouter.get('/', orderController.list);
ordersRouter.get('/:orderNo', orderController.get);
ordersRouter.get('/:orderNo/invoice', orderController.invoice);
ordersRouter.post('/:orderNo/pay', orderController.pay);
ordersRouter.post('/:orderNo/verify-payment', ...body, validate(orderValidation.verifyPayment), orderController.verifyPayment);
ordersRouter.post('/:orderNo/cancel', ...body, validate(orderValidation.cancel), orderController.cancel);
ordersRouter.post('/:orderNo/return', ...body, validate(orderValidation.returnRequest), orderController.requestReturn);

module.exports = { checkoutRouter, ordersRouter };
