#!/usr/bin/env node
/**
 * Creates (or promotes) an operations-desk admin account.
 *
 *   ADMIN_PASSWORD='a-strong-password' npm run create-admin -- --email ops@yourdomain.in --name "Operations Desk"
 *
 * The password is read from ADMIN_PASSWORD so it never appears in shell history arguments.
 * With the embedded database, stop the API first (PGlite is single-process).
 */
import bcrypt from 'bcryptjs';
import { closeDb, db, initDb } from '../src/db/index.js';
import { seedCatalog } from '../src/db/seed.js';

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
};

const email = arg('email')?.trim().toLowerCase();
const name = arg('name') ?? 'Operations Desk';
const password = process.env.ADMIN_PASSWORD;

async function main() {
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    console.error('Usage: ADMIN_PASSWORD=... npm run create-admin -- --email you@domain --name "Your Name"');
    return 1;
  }
  if (!password || password.length < 12) {
    console.error('Set ADMIN_PASSWORD to at least 12 characters.');
    return 1;
  }
  await initDb();
  await seedCatalog();
  const hash = await bcrypt.hash(password, 12);
  const existing = await db.one('SELECT id FROM users WHERE email = $1', [email]);
  if (existing) {
    await db.query(`UPDATE users SET role = 'admin', name = $1, password_hash = $2 WHERE id = $3`, [name, hash, existing.id]);
    console.log(`Updated ${email} as admin.`);
  } else {
    await db.query(`INSERT INTO users (role, name, email, password_hash) VALUES ('admin', $1, $2, $3)`, [name, email, hash]);
    console.log(`Created admin ${email}.`);
  }
  await closeDb();
  return 0;
}

process.exitCode = await main();
