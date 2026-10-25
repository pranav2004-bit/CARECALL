import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * Thin database facade. Both drivers expose `query(sql, params) -> { rows }`
 * with $1-style placeholders, so the rest of the app never needs to know
 * whether it is talking to PGlite (embedded) or a PostgreSQL server.
 */
let driver = null;

async function createDriver({ memory = false } = {}) {
  if (config.databaseUrl && !memory) {
    const { default: pg } = await import('pg');
    // Return DATE columns as plain 'YYYY-MM-DD' strings to match PGlite.
    pg.types.setTypeParser(1082, (v) => v);
    const pool = new pg.Pool({
      connectionString: config.databaseUrl,
      ssl: config.databaseUrl.includes('sslmode=require') ? { rejectUnauthorized: false } : undefined,
      max: 10,
    });
    return {
      kind: 'postgres',
      query: (sql, params) => pool.query(sql, params),
      exec: (sql) => pool.query(sql),
      async transaction(fn) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const result = await fn({ query: (s, p) => client.query(s, p) });
          await client.query('COMMIT');
          return result;
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        } finally {
          client.release();
        }
      },
      close: () => pool.end(),
    };
  }

  const { PGlite } = await import('@electric-sql/pglite');
  let dataDir;
  if (!memory) {
    fs.mkdirSync(config.dataDir, { recursive: true });
    dataDir = config.dataDir;
  }
  const lite = await PGlite.create(dataDir ? { dataDir } : {});
  // PGlite returns DATE columns as JS Dates; normalise to 'YYYY-MM-DD'.
  const parsers = { 1082: (v) => v };
  return {
    kind: memory ? 'pglite-memory' : 'pglite',
    query: (sql, params) => lite.query(sql, params, { parsers }),
    exec: (sql) => lite.exec(sql),
    transaction: (fn) => lite.transaction((tx) => fn({ query: (s, p) => tx.query(s, p, { parsers }) })),
    close: () => lite.close(),
  };
}

export async function initDb(options = {}) {
  if (driver) return driver;
  driver = await createDriver(options);
  const schema = fs.readFileSync(path.join(here, 'schema.sql'), 'utf8');
  await driver.exec(schema);
  return driver;
}

export async function closeDb() {
  if (driver) await driver.close();
  driver = null;
}

function current() {
  if (!driver) throw new Error('Database not initialised — call initDb() first');
  return driver;
}

export const db = {
  get kind() {
    return current().kind;
  },
  query: (sql, params = []) => current().query(sql, params),
  async many(sql, params = []) {
    return (await current().query(sql, params)).rows;
  },
  async one(sql, params = []) {
    return (await current().query(sql, params)).rows[0] ?? null;
  },
  transaction: (fn) => current().transaction(fn),
};
