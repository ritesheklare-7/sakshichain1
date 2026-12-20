import crypto from 'node:crypto';
import express from 'express';
import bcrypt from 'bcryptjs';
import { signupSchema, loginSchema, sanitizeDisplayText } from '../schemas.js';
import { validateBody, issueSessionCookie, clearSessionCookie, buildRequireAuth } from '../middleware.js';

export function buildAuthRouter(db, config, authLimiter) {
  const router = express.Router();
  const requireAuth = buildRequireAuth(db, config);

  const findByEmail = db.prepare('SELECT id, name, email, pass_hash, role, created_at FROM users WHERE email = ?');
  const insertUser = db.prepare(`
    INSERT INTO users (id, name, email, pass_hash, role, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  // Dummy hash for constant-time comparison when email does not exist
  const dummyHash = bcrypt.hashSync('sakshichain-dummy-timing-shield', config.bcryptRounds);

  router.post('/signup', authLimiter, validateBody(signupSchema), async (req, res, next) => {
    try {
      const { email, password, role } = req.validated;
      const name = sanitizeDisplayText(req.validated.name);

      if (name.length < 2) {
        return res.status(400).json({ error: 'Name must be at least 2 characters.' });
      }

      const existing = findByEmail.get(email);
      if (existing) {
        return res.status(409).json({ error: 'An account with this email already exists.' });
      }

      const id = crypto.randomUUID();
      const passHash = await bcrypt.hash(password, config.bcryptRounds);
      const createdAt = new Date().toISOString();

      insertUser.run(id, name, email, passHash, role, createdAt);

      const user = { id, name, email, role, created_at: createdAt };
      issueSessionCookie(res, user, config);

      return res.status(201).json({ user });
    } catch (err) {
      if (err && err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        return res.status(409).json({ error: 'An account with this email already exists.' });
      }
      return next(err);
    }
  });

  router.post('/login', authLimiter, validateBody(loginSchema), async (req, res, next) => {
    try {
      const { email, password } = req.validated;
      const user = findByEmail.get(email);

      const hashToCheck = user ? user.pass_hash : dummyHash;
      const matches = await bcrypt.compare(password, hashToCheck);

      if (!user || !matches) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      const safeUser = {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        created_at: user.created_at,
      };
      issueSessionCookie(res, safeUser, config);

      return res.json({ user: safeUser });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/logout', (req, res) => {
    clearSessionCookie(res, config);
    return res.json({ ok: true });
  });

  router.get('/me', requireAuth, (req, res) => {
    return res.json({ user: req.user });
  });

  return router;
}
