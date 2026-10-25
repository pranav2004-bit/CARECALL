import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import { config } from './config.js';
import { db } from './db/index.js';
import { errorHandler, notFoundHandler } from './middleware/errors.js';
import adminRoutes from './routes/admin.js';
import alertRoutes from './routes/alerts.js';
import authRoutes from './routes/auth.js';
import bookingRoutes from './routes/bookings.js';
import catalogRoutes from './routes/catalog.js';
import commerceRoutes from './routes/commerce.js';
import familyRoutes from './routes/family.js';
import healthRoutes from './routes/health.js';
import professionalRoutes from './routes/professional.js';
import recordRoutes from './routes/records.js';
import triageRoutes from './routes/triage.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://unpkg.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com'],
          imgSrc: ["'self'", 'data:', 'blob:', 'https://*.tile.openstreetmap.org', 'https://unpkg.com'],
          connectSrc: ["'self'", 'ws:', 'wss:'],
          mediaSrc: ["'self'", 'blob:'],
          frameAncestors: ["'none'"],
        },
      },
      crossOriginEmbedderPolicy: false,
    }),
  );
  app.use(cors({ origin: config.corsOrigins, credentials: true }));
  app.use(express.json({ limit: '200kb' }));
  app.use(cookieParser());

  app.get('/api/health', async (req, res) => {
    await db.one('SELECT 1 AS ok');
    res.json({ status: 'ok', database: db.kind, time: new Date().toISOString() });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/catalog', catalogRoutes);
  app.use('/api/triage', triageRoutes);
  app.use('/api/bookings', bookingRoutes);
  app.use('/api/alerts', alertRoutes);
  app.use('/api/pro', professionalRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api', healthRoutes);
  app.use('/api', recordRoutes);
  app.use('/api', familyRoutes);
  app.use('/api', commerceRoutes);
  app.use('/api', notFoundHandler);

  // In production the built React portal is served from the same origin.
  if (fs.existsSync(path.join(config.clientDist, 'index.html'))) {
    app.use(express.static(config.clientDist, { index: false, maxAge: '7d', immutable: false }));
    app.get(/^(?!\/api|\/socket\.io).*/, (req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(config.clientDist, 'index.html'));
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
