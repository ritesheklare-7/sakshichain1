import express from 'express';
import { buildRequireAuth } from '../middleware.js';

export function buildUsersRouter(db, config) {
  const router = express.Router();
  const requireAuth = buildRequireAuth(db, config);

  const listRecipients = db.prepare(`
    SELECT id, name, role
    FROM users
    WHERE id != ?
    ORDER BY name ASC
  `);

  // Returns only id, name, and role for Transfer recipient selection (no emails or hashes)
  router.get('/', requireAuth, (req, res) => {
    const users = listRecipients.all(req.user.id);
    return res.json({ users });
  });

  return router;
}
