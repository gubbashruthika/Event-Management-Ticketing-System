'use strict';

/*
 * setup-admin.js - creates (or resets) the DEMO administrator account.
 *
 *   npm run setup-admin
 *   node setup-admin.js you@example.com YourPassword1
 *
 * Default demo credentials (for local demonstration ONLY):
 *   email:    admin@example.com
 *   password: Admin@12345
 *
 * WARNING: never use these demo credentials in production. Pick your own
 * email and a strong password, e.g.  node setup-admin.js me@college.edu "S0me-Strong-Pass!"
 */

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const db = require('./db');

const DEFAULT_EMAIL = 'admin@example.com';
const DEFAULT_PASSWORD = 'Admin@12345';

async function main() {
  const email = (process.argv[2] || process.env.ADMIN_EMAIL || DEFAULT_EMAIL).trim().toLowerCase();
  const password = process.argv[3] || process.env.ADMIN_PASSWORD || DEFAULT_PASSWORD;
  const name = process.env.ADMIN_NAME || 'Demo Admin';

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    console.error('Error: "' + email + '" is not a valid email address.');
    process.exit(1);
  }
  if (password.length < 8 || password.length > 64 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    console.error('Error: password must be 8-64 characters and contain at least one letter and one number.');
    process.exit(1);
  }

  const passwordHash = await bcrypt.hash(password, 10);

  const data = db.load();
  const seeded = db.seedIfNeeded(data);
  const existing = data.users.find((u) => u.email === email);

  if (existing && existing.role !== 'admin') {
    console.error('Error: ' + email + ' is already registered as a normal user. Choose a different admin email.');
    process.exit(1);
  }

  if (existing) {
    existing.passwordHash = passwordHash;
    console.log('Administrator already existed - password has been reset.');
  } else {
    data.users.push({
      id: crypto.randomUUID(),
      name,
      email,
      passwordHash,
      role: 'admin',
      createdAt: new Date().toISOString()
    });
    console.log('Administrator created.');
  }

  db.save(data);
  if (seeded) console.log('Sample events were added to the database.');

  console.log('');
  console.log('  Admin email:    ' + email);
  console.log('  Admin password: ' + (process.argv[3] || process.env.ADMIN_PASSWORD ? '(the password you supplied)' : password));
  console.log('');
  console.log('WARNING: these are DEMO credentials for local use only. Do not use them in production.');
}

main().catch((err) => {
  console.error('Setup failed:', err.message);
  process.exit(1);
});
