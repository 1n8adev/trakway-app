const express = require('express');
const requireCustomer = require('../../../middlewares/requireCustomer');
const { limitRequests } = require('../../../middlewares/rateLimit');
const monitorController = require('./monitor.controller');

// Mounted at /api/monitor — logged-in customers only. The dashboard's "Monitor" button.
const router = express.Router();
const linkLimit = limitRequests({
  windowMinutes: 15, max: 20, count: 'all', message: 'Too many attempts. Please try again in a few minutes.',
});

router.use(...requireCustomer);
router.post('/login-link', linkLimit, monitorController.loginLink);

module.exports = router;
