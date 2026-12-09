// Business logic for admin auth. Throws ApiError on rule violations.
const ApiError = require('../../../utils/ApiError');
const jwt = require('../../../utils/jwt');
const password = require('../../../utils/password');
const env = require('../../../config/env');
const { passwordProblem } = require('../../../utils/passwordPolicy');
const { findAdminWithRole, toAccess } = require('../../../middlewares/adminAccess');
const authRepository = require('./auth.repository');

// Same message for unknown email and wrong password, so emails can't be probed.
const INVALID_CREDENTIALS = 'Invalid email or password';
const MAX_ATTEMPTS = 5;
const LOCK_MINUTES = 15;
const LOCKED = `Too many wrong passwords. This account is locked for ${LOCK_MINUTES} minutes — try again later.`;

// A bcrypt hash compared against for unknown emails, so both paths take about the same time.
const DUMMY_HASH = '$2b$12$U3OaBKTQiA1SjGKQyFtdcefRCwAcROLOsbStfP7.j7ggkg3Jjm5FK';

// The token carries token_version (tv): bumping it in the database signs out every older token.
const issueToken = (admin, tokenVersion) => ({
  token: jwt.sign({ id: admin.id, email: admin.email, type: 'admin', tv: tokenVersion }),
  expiresIn: env.jwt.expiresIn,
});

async function login(email, plainPassword) {
  const admin = await authRepository.findByEmail(email);
  if (!admin) {
    await password.compare(plainPassword, DUMMY_HASH);
    throw ApiError.unauthorized(INVALID_CREDENTIALS);
  }
  if (admin.is_locked) throw new ApiError(423, LOCKED);
  if (!(await password.compare(plainPassword, admin.password_hash))) {
    const nowLocked = await authRepository.recordFailedLogin(admin.id, MAX_ATTEMPTS, LOCK_MINUTES);
    if (nowLocked) throw new ApiError(423, LOCKED);
    throw ApiError.unauthorized(INVALID_CREDENTIALS);
  }
  if (!admin.is_active) {
    throw ApiError.forbidden('This account is disabled. Ask a Super Admin to enable it.');
  }
  await authRepository.recordLogin(admin.id);
  return issueToken(admin, admin.token_version);
}

// The signed-in admin with role and permissions (drives the panel's menu and page access).
async function getProfile(id) {
  const [row, admin] = await Promise.all([findAdminWithRole(id), authRepository.findById(id)]);
  if (!row || !row.is_active) throw ApiError.unauthorized('Account not found or disabled');
  return {
    ...toAccess(row),
    last_login_at: admin.last_login_at,
    password_changed_at: admin.password_changed_at,
    created_at: admin.created_at,
  };
}

// Own password change: needs the current one; every other session is signed out, this one gets a new token.
async function changePassword(id, currentPassword, newPassword) {
  const admin = await authRepository.findById(id);
  if (!admin || !admin.is_active) throw ApiError.unauthorized('Account not found or disabled');
  if (!(await password.compare(currentPassword, admin.password_hash))) {
    throw ApiError.badRequest('Current password is wrong', { current_password: 'Current password is wrong' });
  }
  const problem = passwordProblem(newPassword, { email: admin.email, name: admin.name });
  if (problem) throw ApiError.badRequest(problem, { new_password: problem });
  if (await password.compare(newPassword, admin.password_hash)) {
    throw ApiError.badRequest('Choose a password different from the current one', { new_password: 'Same as the current password' });
  }
  const version = await authRepository.updatePassword(id, await password.hash(newPassword));
  return issueToken(admin, version);
}

module.exports = { login, getProfile, changePassword, MAX_ATTEMPTS, LOCK_MINUTES };
