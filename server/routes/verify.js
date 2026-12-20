import express from 'express';
import { verifyHashSchema, uuidSchema } from '../schemas.js';
import { verifyChain, maskName, hashPrefix, timingSafeEqualHex } from '../crypto.js';
import { validateBody } from '../middleware.js';
import { computeGapInfo } from './evidence.js';

export function buildVerifyRouter(db, config, verifyLimiter) {
  const router = express.Router();

  const findByHash = db.prepare(`
    SELECT e.id, e.file_name, e.size, e.mime, e.sha256, e.status, e.review_status, e.created_at,
           c.title AS case_title, c.status AS case_status,
           u.name AS holder_name, u.role AS holder_role
    FROM evidence e
    JOIN cases c ON c.id = e.case_id
    JOIN users u ON u.id = e.holder_id
    WHERE e.sha256 = ?
    ORDER BY e.created_at DESC
    LIMIT 1
  `);

  const findById = db.prepare(`
    SELECT e.id, e.file_name, e.size, e.mime, e.sha256, e.status, e.review_status, e.created_at,
           c.title AS case_title, c.status AS case_status,
           u.name AS holder_name, u.role AS holder_role
    FROM evidence e
    JOIN cases c ON c.id = e.case_id
    JOIN users u ON u.id = e.holder_id
    WHERE e.id = ?
  `);

  const getCustodyEntries = db.prepare(`
    SELECT l.seq, l.evidence_id, l.action, l.from_user, l.to_user, l.prev_hash, l.entry_hash, l.sig, l.ts,
           fu.name AS from_name, fu.role AS from_role,
           tu.name AS to_name, tu.role AS to_role
    FROM custody_log l
    LEFT JOIN users fu ON fu.id = l.from_user
    LEFT JOIN users tu ON tu.id = l.to_user
    WHERE l.evidence_id = ?
    ORDER BY l.seq ASC
  `);

  const toPublicPayload = (row, entries) => {
    const chain = verifyChain(entries, row.sha256, config.serverSecret);
    const gap = computeGapInfo(row, entries, config.ackTimeoutMin);

    // Public response NEVER leaks email, user IDs, or private metadata
    return {
      match: true,
      caseTitle: row.case_title,
      caseStatus: row.case_status,
      reviewStatus: row.review_status,
      fileName: row.file_name,
      fileSize: row.size,
      fileMime: row.mime,
      status: row.status,
      holderMasked: maskName(row.holder_name),
      holderRole: row.holder_role,
      createdAt: row.created_at,
      chain: {
        intact: chain.intact,
        brokenAtSeq: chain.brokenAtSeq,
      },
      gap: {
        isGap: row.case_status === 'OPEN' && gap.isGap,
        minutesPending: gap.minutesPending,
      },
      timeline: entries.map((e) => ({
        seq: e.seq,
        action: e.action,
        fromMasked: e.from_name ? maskName(e.from_name) : null,
        fromRole: e.from_role || null,
        toMasked: e.to_name ? maskName(e.to_name) : null,
        toRole: e.to_role || null,
        hashPrefix: hashPrefix(e.entry_hash, 10),
        ts: e.ts,
        isBroken: !chain.intact && e.seq === chain.brokenAtSeq,
      })),
    };
  };

  router.post('/', verifyLimiter, validateBody(verifyHashSchema), (req, res) => {
    const { sha256 } = req.validated;
    const row = findByHash.get(sha256);

    if (!row) {
      return res.json({
        match: false,
        message: 'No match / file differs from any recorded evidence.',
      });
    }

    const entries = getCustodyEntries.all(row.id);
    return res.json(toPublicPayload(row, entries));
  });

  router.get('/:evidenceId', verifyLimiter, (req, res) => {
    const parsedId = uuidSchema.safeParse(req.params.evidenceId);
    if (!parsedId.success) {
      return res.status(400).json({ error: 'Invalid verification link.' });
    }
    const row = findById.get(parsedId.data);
    if (!row) {
      return res.status(404).json({ error: 'No evidence record was found for this link.' });
    }

    const entries = getCustodyEntries.all(row.id);
    const chain = verifyChain(entries, row.sha256, config.serverSecret);
    return res.json({
      exists: true,
      caseTitle: row.case_title,
      caseStatus: row.case_status,
      reviewStatus: row.review_status,
      status: row.status,
      createdAt: row.created_at,
      chain: {
        intact: chain.intact,
        brokenAtSeq: chain.brokenAtSeq,
      },
    });
  });

  router.post('/:evidenceId', verifyLimiter, validateBody(verifyHashSchema), (req, res) => {
    const parsedId = uuidSchema.safeParse(req.params.evidenceId);
    if (!parsedId.success) {
      return res.status(400).json({ error: 'Invalid verification link.' });
    }
    const row = findById.get(parsedId.data);
    if (!row) {
      return res.status(404).json({ error: 'No evidence record was found for this link.' });
    }

    const entries = getCustodyEntries.all(row.id);
    const matches = timingSafeEqualHex(req.validated.sha256, row.sha256);

    if (!matches) {
      const chain = verifyChain(entries, row.sha256, config.serverSecret);
      return res.json({
        match: false,
        caseTitle: row.case_title,
        caseStatus: row.case_status,
        chain: {
          intact: chain.intact,
          brokenAtSeq: chain.brokenAtSeq,
        },
        message: 'No match / file differs from the recorded evidence for this case.',
      });
    }

    return res.json(toPublicPayload(row, entries));
  });

  return router;
}
