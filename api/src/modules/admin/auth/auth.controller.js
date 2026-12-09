// HTTP layer: read req, call auth.service, send response via utils/response.
const asyncHandler = require('../../../utils/asyncHandler');
const response = require('../../../utils/response');
const authService = require('./auth.service');

const login = asyncHandler(async (req, res) => {
  const result = await authService.login(req.body.email.trim(), req.body.password);
  response.success(res, result, 'Login successful');
});

const me = asyncHandler(async (req, res) => {
  const admin = await authService.getProfile(req.user.id);
  response.success(res, admin);
});

// Returns a fresh token: every other session of this admin is signed out.
const changePassword = asyncHandler(async (req, res) => {
  const result = await authService.changePassword(req.user.id, req.body.current_password, req.body.new_password);
  response.success(res, result, 'Password changed. Other sessions have been signed out.');
});

module.exports = { login, me, changePassword };
