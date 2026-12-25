// HTTP layer for the dashboard "Monitor" button: a one-time login link to the tracking platform.
const asyncHandler = require('../../../utils/asyncHandler');
const response = require('../../../utils/response');
const trackingPlatform = require('../../tracking-platform/tracking-platform.service');

// POST /api/monitor/login-link → { url, expires_at } (the browser goes to url; it is single-use and short-lived).
const loginLink = asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  response.success(res, await trackingPlatform.loginLink(req.customer.id));
});

module.exports = { loginLink };
