// Reversible encryption (AES-256-GCM) for secrets we must send on later, e.g. the customer's password for the
// tracking platform. Any key string works: it is hashed to 32 bytes. Output "v1.<iv>.<tag>.<data>" (base64url).
const crypto = require('crypto');

const keyFrom = (secret) => crypto.createHash('sha256').update(String(secret)).digest();

function encrypt(plain, secret) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyFrom(secret), iv);
  const data = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return ['v1', iv, cipher.getAuthTag(), data].map((part) => (typeof part === 'string' ? part : part.toString('base64url'))).join('.');
}

// Throws if the value was changed or the key is wrong.
function decrypt(value, secret) {
  const [version, iv, tag, data] = String(value).split('.');
  if (version !== 'v1' || !iv || !tag || data === undefined) throw new Error('Unknown secret format');
  const decipher = crypto.createDecipheriv('aes-256-gcm', keyFrom(secret), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
}

module.exports = { encrypt, decrypt };
