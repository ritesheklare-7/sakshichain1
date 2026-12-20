import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { initDb } from './db.js';
import { seedDemoData } from './seed.js';
import {
  buildHttpsRedirect,
  buildCsrfOriginCheck,
  notFoundApiHandler,
  errorHandler,
} from './middleware.js';
import { buildAuthRouter } from './routes/auth.js';
import { buildUsersRouter } from './routes/users.js';
import { buildCasesRouter } from './routes/cases.js';
import { buildEvidenceRouter } from './routes/evidence.js';
import { buildVerifyRouter } from './routes/verify.js';

export function createApp(config) {
  const db = initDb(config.sqlitePath);
  if (config.seedDemo) {
    seedDemoData(db, config);
  }

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Enforce HTTPS redirect in production (skips /api/health)
  app.use(buildHttpsRedirect(config));

  // Security headers via helmet with strict CSP
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          connectSrc: ["'self'"],
          fontSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameSrc: ["'none'"],
          frameAncestors: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          ...(config.isProd ? { upgradeInsecureRequests: [] } : {}),
        },
      },
      hsts: config.isProd
        ? { maxAge: 31536000, includeSubDomains: true, preload: true }
        : false,
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      crossOriginOpenerPolicy: { policy: 'same-origin' },
      crossOriginResourcePolicy: { policy: 'same-origin' },
    })
  );

  // CORS — strict allowlist
  app.use(
    cors({
      origin(origin, cb) {
        if (!origin) return cb(null, true);
        if (config.allowedOrigins.includes(origin)) {
          return cb(null, true);
        }
        return cb(new Error('CORS: origin denied'));
      },
      credentials: true,
      methods: ['GET', 'POST', 'OPTIONS'],
      allowedHeaders: ['Content-Type'],
    })
  );

  // Body parsing with strict size limit (files are NEVER uploaded)
  app.use(express.json({ limit: '32kb', strict: true }));
  app.use(cookieParser());

  // CSRF Origin/Referer check on mutating routes
  app.use(buildCsrfOriginCheck(config));

  // Rate limiters
  const authLimiter = rateLimit({
    windowMs: config.rateLimits.windowMs,
    max: config.rateLimits.authMax,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication attempts. Please try again later.' },
  });

  const apiLimiter = rateLimit({
    windowMs: config.rateLimits.windowMs,
    max: config.rateLimits.apiMax,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests. Please slow down and try again.' },
  });

  const verifyLimiter = rateLimit({
    windowMs: config.rateLimits.windowMs,
    max: config.rateLimits.verifyMax,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many verification requests. Please wait and try again.' },
  });

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'sakshichain' });
  });

  // API Routes
  app.use('/api/auth', buildAuthRouter(db, config, authLimiter));
  app.use('/api/users', apiLimiter, buildUsersRouter(db, config));
  app.use('/api/cases', apiLimiter, buildCasesRouter(db, config));
  app.use('/api/evidence', apiLimiter, buildEvidenceRouter(db, config));
  app.use('/api/verify', buildVerifyRouter(db, config, verifyLimiter));

  // Explicitly block any unknown /api route (no custody log mutate endpoints)
  app.all('/api/custody*', (_req, res) => {
    res.status(405).json({ error: 'Custody log is append-only and cannot be modified.' });
  });
  app.use('/api/*', notFoundApiHandler);

  // Serve built React app in production (or whenever dist/ exists)
  const distDir = path.resolve(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir, { dotfiles: 'deny', index: false }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.use(errorHandler);

  return { app, db };
}
