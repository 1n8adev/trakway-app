const bcrypt = require('bcryptjs');

// 12 rounds: ~4x the work of the old 10 for anyone guessing; existing hashes keep verifying.
const SALT_ROUNDS = 12;

const hash = (plain) => bcrypt.hash(plain, SALT_ROUNDS);
const compare = (plain, hashed) => bcrypt.compare(plain, hashed);

module.exports = { hash, compare };
