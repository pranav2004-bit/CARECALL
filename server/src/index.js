import http from 'node:http';
import { createApp } from './app.js';
import { config } from './config.js';
import { closeDb, db, initDb } from './db/index.js';
import { seedIfEmpty } from './db/seed.js';
import { initRealtime } from './services/realtime.js';
import { startScheduler, stopScheduler } from './services/scheduler.js';

await initDb();
await seedIfEmpty();

const app = createApp();
const server = http.createServer(app);
initRealtime(server);
startScheduler();

server.listen(config.port, () => {
  console.log(`CareCall API listening on http://localhost:${config.port} (database: ${db.kind})`);
});

async function shutdown(signal) {
  console.log(`${signal} received, shutting down`);
  stopScheduler();
  server.close();
  await closeDb();
  process.exit(0);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
