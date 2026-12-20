import jwt from 'jsonwebtoken';
import { sanitizeDisplayText } from './schemas.js';

export function buildHttpsRedirect(config) {
  return (req, res, next) => {
    if (!config.isProd) return next();
    if (req.path === '/api/health') return next();
    const proto = req.get('x-forwarded-proto') || req.protocol;
    if (proto !== 'https') {
      const host = req.get('host');
      if (host && /^[a-z0-9.-]+(:\d+)?$/i.test(host)) {
        return res.redirect(301, `https://${host}${req.originalUrl}`);
      }
      return res.status(403).json({ error: 'HTTPS is required.' });
    }
    return next();
  };
}

export function buildCsrfOriginCheck(config) {
  const mutating = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
  return (req, res, next) => {
    if (!mutating.has(req.method)) return next();

    const originHeader = req.get('origin');
    const refererHeader = req.get('referer');

    const getAllowedSet = () => {
      const set = new Set(config.allowedOrigins);
      const host = req.get('host');
      if (host) {
        set.add(`https://${host}`);
        if (!config.isProd) {
          set.add(`http://${host}`);
        }
      }
      return set;
    };

    const allowed = getAllowedSet();

    if (originHeader) {
      if (originHeader === 'null' || !allowed.has(originHeader)) {
        return res.status(403).json({ error: 'Request origin is not allowed.' });
      }
      return next();
    }

    if (refererHeader) {
      try {
        const refOrigin = new URL(refererHeader).origin;
        if (!allowed.has(refOrigin)) {
          return res.status(403).json({ error: 'Request referer is not allowed.' });
        }
      } catch {
        return res.status(403).json({ error: 'Invalid request referer.' });
      }
    }

    return next();
  };
}

export function issueSessionCookie(res, user, config) {
  const token = jwt.sign(
    {
      sub: user.id,
      role: user.role,
    },
    config.jwtSecret,
    {
      algorithm: 'HS256',
      expiresIn: '12h',
      issuer: 'sakshichain',
      audience: 'sakshichain-web',
    }
  );

  res.cookie(config.cookieName, token, {
    httpOnly: true,
    secure: config.isProd,
    sameSite: config.isProd ? 'none' : 'lax',
    path: '/',
    maxAge: 12 * 60 * 60 * 1000,
  });

  return token;
}

export function clearSessionCookie(res, config) {
  res.clearCookie(config.cookieName, {
    httpOnly: true,
    secure: config.isProd,
    sameSite: config.isProd ? 'none' : 'lax',
    path: '/',
  });
}

export function buildRequireAuth(db, config) {
  const getUserStmt = db.prepare('SELECT id, name, email, role, created_at FROM users WHERE id = ?');

  return (req, res, next) => {
    const token = req.cookies?.[config.cookieName];
    if (!token || typeof token !== 'string') {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    try {
      const payload = jwt.verify(token, config.jwtSecret, {
        algorithms: ['HS256'],
        issuer: 'sakshichain',
        audience: 'sakshichain-web',
      });

      if (!payload || typeof payload.sub !== 'string') {
        return res.status(401).json({ error: 'Invalid session.' });
      }

      const user = getUserStmt.get(payload.sub);
      if (!user) {
        clearSessionCookie(res, config);
        return res.status(401).json({ error: 'Session is no longer valid.' });
      }

      req.user = user;
      return next();
    } catch {
      clearSessionCookie(res, config);
      return res.status(401).json({ error: 'Session expired or invalid.' });
    }
  };
}

export function validateBody(schema) {
  return (req, res, next) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      return res.status(400).json({
        error: firstIssue ? sanitizeDisplayText(firstIssue.message) : 'Invalid request payload.',
      });
    }
    req.validated = parsed.data;
    return next();
  };
}

export function notFoundApiHandler(req, res) {
  res.status(404).json({ error: 'Endpoint not found.' });
}

export function errorHandler(err, req, res, _next) {
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request payload is too large.' });
  }
  if (err && err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ error: 'Malformed JSON payload.' });
  }
  if (err && err.message && err.message.startsWith('CORS:')) {
    return res.status(403).json({ error: 'Origin not permitted.' });
  }
  // Log minimal internal error without secrets or stack sent to client
  if (process.env.NODE_ENV !== 'test') {
    console.error('[server-error]', err?.code || err?.name || 'Error');
  }
  return res.status(500).json({ error: 'An unexpected error occurred. Please try again.' });
}
