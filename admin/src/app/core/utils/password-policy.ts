// Same rules as the API (utils/passwordPolicy.js), for instant feedback while typing.
export const PASSWORD_MIN = 10;

const COMMON = ['password', 'admin', 'trakway', 'qwerty', '123456', 'welcome', 'letmein', 'iloveyou'];

export function passwordProblem(password: string, ctx: { email?: string; name?: string } = {}): string | null {
  if (!password) return 'Password is required';
  if (password.length < PASSWORD_MIN) return `At least ${PASSWORD_MIN} characters`;
  if (password.length > 72) return 'At most 72 characters';
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
    return 'Use upper and lower case letters, a number and a symbol';
  }
  if (/\s/.test(password)) return "Can't contain spaces";
  const lower = password.toLowerCase();
  if (COMMON.some((w) => lower.includes(w))) return 'Too easy to guess';
  const local = ctx.email?.split('@')[0]?.toLowerCase() ?? '';
  if (local.length >= 4 && lower.includes(local)) return "Can't contain the email name";
  const first = ctx.name?.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  if (first.length >= 4 && lower.includes(first)) return "Can't contain the person's name";
  return null;
}

// 0–4 for the strength bar.
export function passwordScore(password: string): number {
  if (!password) return 0;
  let score = 0;
  if (password.length >= PASSWORD_MIN) score++;
  if (password.length >= 14) score++;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score++;
  if (/\d/.test(password) && /[^A-Za-z0-9]/.test(password)) score++;
  return score;
}

// 16 random characters, always meeting the rules (crypto-random).
export function generatePassword(): string {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnpqrstuvwxyz', '23456789', '!@#$%^&*-_=+?'];
  const all = sets.join('');
  const pick = (chars: string) => chars[crypto.getRandomValues(new Uint32Array(1))[0] % chars.length];
  const chars = [...sets.map(pick), ...Array.from({ length: 12 }, () => pick(all))];
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}
