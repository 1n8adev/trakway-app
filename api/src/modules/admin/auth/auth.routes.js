const express = require('express');
const validate = require('../../../middlewares/validate');
const { authenticate, authorize } = require('../../../middlewares/auth');
const { loadAdmin } = require('../../../middlewares/adminAccess');
const { limitRequests } = require('../../../middlewares/rateLimit');
const authValidation = require('./auth.validation');
const authController = require('./auth.controller');

const router = express.Router();

// Per IP: 10 failed sign-ins in 15 minutes (each account also locks after 5 wrong passwords in a row).
const loginLimit = limitRequests({
  windowMinutes: 15,
  max: 10,
  count: 'failed',
  message: 'Too many failed sign-in attempts. Please wait 15 minutes and try again.',
});
// Per IP: 10 failed password changes in 15 minutes.
const passwordLimit = limitRequests({
  windowMinutes: 15,
  max: 10,
  count: 'failed',
  message: 'Too many attempts. Please wait 15 minutes and try again.',
});

const signedIn = [authenticate, authorize('admin'), loadAdmin];

router.post('/login', loginLimit, validate(authValidation.login), authController.login);
router.get('/me', ...signedIn, authController.me);
router.put('/password', ...signedIn, passwordLimit, validate(authValidation.changePassword), authController.changePassword);

module.exports = router;
