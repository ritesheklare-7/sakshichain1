import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

function loadDotEnv() {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

export function loadConfig(overrides = {}) {
  loadDotEnv();
  const nodeEnv = overrides.nodeEnv ?? process.env.NODE_ENV ?? 'development';
  const isProd = nodeEnv === 'production';
  const isTest = nodeEnv === 'test';

  let jwtSecret = overrides.jwtSecret ?? process.env.JWT_SECRET;
  let serverSecret = overrides.serverSecret ?? process.env.SERVER_SECRET;

  if (isProd) {
    if (!jwtSecret || jwtSecret.length < 32) {
      throw new Error('FATAL: JWT_SECRET environment variable (min 32 chars) is required in production.');
    }
    if (!serverSecret || serverSecret.length < 32) {
      throw new Error('FATAL: SERVER_SECRET environment variable (min 32 chars) is required in production.');
    }
    if (jwtSecret === serverSecret) {
      throw new Error('FATAL: JWT_SECRET and SERVER_SECRET must be distinct values in production.');
    }
  } else {
    // Ephemeral dev/test secrets if unset (never logged)
    if (!jwtSecret || jwtSecret.length < 16) {
      jwtSecret = crypto.createHash('sha256').update('sakshichain-dev-jwt-' + process.cwd()).digest('hex');
    }
    if (!serverSecret || serverSecret.length < 16) {
      serverSecret = crypto.createHash('sha256').update('sakshichain-dev-hmac-' + process.cwd()).digest('hex');
    }
  }

  const portRaw = Number(overrides.port ?? process.env.PORT ?? 3000);
  const port = Number.isFinite(portRaw) && portRaw > 0 ? portRaw : 3000;

  const seedDemoRaw = overrides.seedDemo ?? process.env.SEED_DEMO ?? 'false';
  const seedDemo = String(seedDemoRaw).toLowerCase() === 'true';

  const ackRaw = overrides.ackTimeoutMin ?? process.env.ACK_TIMEOUT_MIN;
  let ackTimeoutMin = 1440;
  if (ackRaw !== undefined && ackRaw !== '') {
    const parsed = Number(ackRaw);
    if (Number.isFinite(parsed) && parsed > 0) ackTimeoutMin = parsed;
  } else if (seedDemo) {
    ackTimeoutMin = 2;
  }

  const sqlitePath =
    overrides.sqlitePath ??
    process.env.SQLITE_PATH ??
    (isTest ? ':memory:' : path.resolve(process.cwd(), 'data', 'sakshichain.db'));

  const appOrigin = overrides.appOrigin ?? process.env.APP_ORIGIN ?? '';
  const allowedOrigins = appOrigin
    ? appOrigin.split(',').map((s) => s.trim()).filter(Boolean)
    : isProd
      ? []
      : ['http://localhost:5173', 'http://127.0.0.1:5173', `http://localhost:${port}`, `http://127.0.0.1:${port}`];

  return {
    nodeEnv,
    isProd,
    isTest,
    port,
    jwtSecret,
    serverSecret,
    sqlitePath,
    ackTimeoutMin,
    seedDemo,
    allowedOrigins,
    cookieName: 'sakshi_session',
    bcryptRounds: isTest ? 4 : 12,
    rateLimits: overrides.rateLimits ?? {
      authMax: isTest ? 1000 : 15,
      apiMax: isTest ? 1000 : 120,
      verifyMax: isTest ? 1000 : 40,
      windowMs: 15 * 60 * 1000,
    },
  };
}
