// Creates a Super Admin, or resets the password (and unlocks / signs out) if the email already exists.
// Emergency access: works even when nobody can sign in to the panel.
// Usage: npm run seed:admin -- <email> [password] [name]
// If no password is given, a random one is generated and printed once.
const crypto = require('crypto');
const { pool } = require('../../config/db');
const password = require('../../utils/password');
const { passwordProblem } = require('../../utils/passwordPolicy');

async function createAdmin() {
  const [email, givenPassword, name = 'Admin'] = process.argv.slice(2);
  if (!email) {
    throw new Error('Usage: npm run seed:admin -- <email> [password] [name]');
  }
  const problem = givenPassword && passwordProblem(givenPassword, { email, name });
  if (problem) throw new Error(problem);

  // Generated: 18 random characters + a fixed mix so it always meets the policy.
  const plain = givenPassword || `${crypto.randomBytes(14).toString('base64url')}#9aA`;
  const hashed = await password.hash(plain);

  const { rows } = await pool.query(
    `INSERT INTO admin_users (name, email, password_hash, role_id, password_changed_at)
     VALUES ($1, LOWER($2), $3, (SELECT id FROM admin_roles WHERE is_system), NOW())
     ON CONFLICT (LOWER(email))
     DO UPDATE SET password_hash = EXCLUDED.password_hash, is_active = TRUE, role_id = EXCLUDED.role_id,
       token_version = admin_users.token_version + 1, failed_login_count = 0, locked_until = NULL,
       password_changed_at = NOW(), updated_at = NOW()
     RETURNING id, email, (xmax = 0) AS inserted`,
    [name, email, hashed],
  );

  const admin = rows[0];
  console.log(`${admin.inserted ? 'Created' : 'Updated'} admin #${admin.id}: ${admin.email}`);
  if (!givenPassword) {
    console.log(`Generated password: ${plain}`);
    console.log('Store it now — it will not be shown again.');
  }
}

createAdmin()
  .catch((err) => {
    console.error('Seed failed:', err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
