// Password rules for admin panel accounts.
const MIN = 10;
const MAX = 72; // bcrypt only uses the first 72 bytes

const COMMON = ['password', 'admin', 'trakway', 'qwerty', '123456', 'welcome', 'letmein', 'iloveyou'];

// Returns a message describing what's wrong, or null when the password is acceptable.
function passwordProblem(password, { email, name } = {}) {
  if (typeof password !== 'string' || !password) return 'Password is required';
  if (password.length < MIN) return `Password must be at least ${MIN} characters`;
  if (Buffer.byteLength(password, 'utf8') > MAX) return `Password must be at most ${MAX} characters`;
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
    return 'Use upper and lower case letters, a number and a symbol';
  }
  if (/\s/.test(password)) return 'Password can\'t contain spaces';
  const lower = password.toLowerCase();
  if (COMMON.some((word) => lower.includes(word))) return 'Password is too easy to guess';
  const local = typeof email === 'string' ? email.split('@')[0].toLowerCase() : '';
  if (local.length >= 4 && lower.includes(local)) return 'Password can\'t contain your email name';
  const first = typeof name === 'string' ? name.trim().split(/\s+/)[0]?.toLowerCase() : '';
  if (first && first.length >= 4 && lower.includes(first)) return 'Password can\'t contain your name';
  return null;
}

module.exports = { passwordProblem, PASSWORD_MIN: MIN };
