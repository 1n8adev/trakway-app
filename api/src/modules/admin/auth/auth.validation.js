// Request validators for admin auth, used with middlewares/validate.
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function login(body) {
  const errors = {};
  if (typeof body.email !== 'string' || !body.email.trim()) {
    errors.email = 'Email is required';
  } else if (!EMAIL_REGEX.test(body.email.trim())) {
    errors.email = 'Email is invalid';
  }
  if (typeof body.password !== 'string' || !body.password) {
    errors.password = 'Password is required';
  }
  return errors;
}

// PUT /auth/password — { current_password, new_password } (strength checked in the service)
function changePassword(body) {
  const errors = {};
  if (typeof body.current_password !== 'string' || !body.current_password) errors.current_password = 'Current password is required';
  if (typeof body.new_password !== 'string' || !body.new_password) errors.new_password = 'New password is required';
  return errors;
}

module.exports = { login, changePassword };
