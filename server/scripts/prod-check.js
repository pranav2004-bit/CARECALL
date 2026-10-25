// Starts the server exactly as production would (NODE_ENV=production, built portal served by
// the API, strict CSP, secure cookies) on port 4100 with its own throwaway database, so the
// production configuration can be checked locally without touching the dev data.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const child = spawn(process.execPath, ['src/index.js'], {
  cwd: root,
  stdio: 'inherit',
  env: {
    ...process.env,
    NODE_ENV: 'production',
    PORT: '4100',
    JWT_SECRET: 'local-production-check-only',
    DATA_DIR: 'data-prod-check',
    UPLOAD_DIR: 'uploads-prod-check',
    CORS_ORIGINS: 'http://localhost:4100',
  },
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
child.on('exit', (code) => process.exit(code ?? 0));
