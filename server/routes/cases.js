import crypto from 'node:crypto';
import express from 'express';
import { createCaseSchema, uuidSchema, sanitizeDisplayText } from '../schemas.js';
import { verifyChain, hashPrefix } from '../crypto.js';
import { buildRequireAuth, validateBody } from '../middleware.js';

export function buildCasesRouter(db, config) {
  const router = express.Router();
  const requireAuth = buildRequireAuth(db, config);

  const listAccessibleCases = db.prepare(`
    SELECT DISTINCT c.id, c.title, c.owner_id, c.status, c.closed_by, c.closed_at, c.created_at,
      cu.name AS closed_by_name,
      (SELECT COUNT(*) FROM evidence e WHERE e.case_id = c.id) AS evidence_count
    FROM cases c
    LEFT JOIN users cu ON cu.id = c.closed_by
    LEFT JOIN evidence e ON e.case_id = c.id
    LEFT JOIN custody_log l ON l.evidence_id = e.id
    WHERE (c.owner_id = ? OR e.holder_id = ? OR l.from_user = ? OR l.to_user = ?)
      AND NOT EXISTS (
        SELECT 1 FROM user_cleared_cases uc WHERE uc.user_id = ? AND uc.case_id = c.id
      )
    ORDER BY c.created_at DESC
  `);

  const listClosableCaseIds = db.prepare(`
    SELECT DISTINCT c.id
    FROM cases c
    LEFT JOIN evidence e ON e.case_id = c.id
    LEFT JOIN custody_log l ON l.evidence_id = e.id
    WHERE c.status IN ('CLOSED_FAILED', 'CLOSED_PASSED')
      AND (c.owner_id = ? OR e.holder_id = ? OR l.from_user = ? OR l.to_user = ?)
      AND NOT EXISTS (
        SELECT 1 FROM user_cleared_cases uc WHERE uc.user_id = ? AND uc.case_id = c.id
      )
  `);

  const insertClearedCase = db.prepare(`
    INSERT OR IGNORE INTO user_cleared_cases (user_id, case_id, cleared_at)
    VALUES (?, ?, ?)
  `);

  const insertCase = db.prepare(`
    INSERT INTO cases (id, title, owner_id, status, created_at)
    VALUES (?, ?, ?, 'OPEN', ?)
  `);

  const getCaseById = db.prepare(`
    SELECT c.*, cu.name AS closed_by_name, cu.role AS closed_by_role
    FROM cases c
    LEFT JOIN users cu ON cu.id = c.closed_by
    WHERE c.id = ?
  `);

  const checkCaseAccess = db.prepare(`
    SELECT 1 AS ok
    FROM cases c
    LEFT JOIN evidence e ON e.case_id = c.id
    LEFT JOIN custody_log l ON l.evidence_id = e.id
    WHERE c.id = ?
      AND (c.owner_id = ? OR e.holder_id = ? OR l.from_user = ? OR l.to_user = ?)
    LIMIT 1
  `);

  const getEvidenceByCase = db.prepare(`
    SELECT e.*, u.name AS holder_name, u.role AS holder_role
    FROM evidence e
    JOIN users u ON u.id = e.holder_id
    WHERE e.case_id = ?
    ORDER BY e.created_at ASC
  `);

  const getCustodyEntries = db.prepare(`
    SELECT l.*, fu.name AS from_name, fu.role AS from_role, tu.name AS to_name, tu.role AS to_role
    FROM custody_log l
    LEFT JOIN users fu ON fu.id = l.from_user
    LEFT JOIN users tu ON tu.id = l.to_user
    WHERE l.evidence_id = ?
    ORDER BY l.seq ASC
  `);

  router.get('/', requireAuth, (req, res) => {
    const uid = req.user.id;
    const cases = listAccessibleCases.all(uid, uid, uid, uid, uid).map((c) => ({
      id: c.id,
      title: c.title,
      ownerId: c.owner_id,
      isOwner: c.owner_id === uid,
      status: c.status,
      closedAt: c.closed_at || null,
      closedByName: c.closed_by_name || null,
      evidenceCount: c.evidence_count,
      createdAt: c.created_at,
    }));
    return res.json({ cases });
  });

  router.post('/', requireAuth, validateBody(createCaseSchema), (req, res) => {
    const title = sanitizeDisplayText(req.validated.title);
    if (title.length < 3) {
      return res.status(400).json({ error: 'Case title must be at least 3 characters.' });
    }
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    insertCase.run(id, title, req.user.id, createdAt);
    return res.status(201).json({
      case: {
        id,
        title,
        ownerId: req.user.id,
        isOwner: true,
        status: 'OPEN',
        closedAt: null,
        closedByName: null,
        evidenceCount: 0,
        createdAt,
      },
    });
  });

  // Clear past CLOSED_FAILED / CLOSED_PASSED cases from THIS user's view only (keeps custody_log append-only!)
  router.post('/clear-history', requireAuth, (req, res) => {
    const uid = req.user.id;
    const rows = listClosableCaseIds.all(uid, uid, uid, uid, uid);
    const now = new Date().toISOString();
    const tx = db.transaction(() => {
      for (const r of rows) {
        insertClearedCase.run(uid, r.id, now);
      }
      return rows.length;
    });
    const clearedCount = tx();
    return res.json({ ok: true, clearedCount });
  });

  // Official Passed Case Report data (ONLY available when Court marked case CLOSED_PASSED)
  router.get('/:id/passed-report', requireAuth, (req, res) => {
    const parsedId = uuidSchema.safeParse(req.params.id);
    if (!parsedId.success) {
      return res.status(400).json({ error: 'Invalid case ID.' });
    }
    const caseId = parsedId.data;
    const uid = req.user.id;

    const targetCase = getCaseById.get(caseId);
    if (!targetCase) {
      return res.status(404).json({ error: 'Case not found.' });
    }

    const allowed = checkCaseAccess.get(caseId, uid, uid, uid, uid);
    if (!allowed) {
      return res.status(403).json({ error: 'You do not have permission to view this case report.' });
    }

    if (targetCase.status !== 'CLOSED_PASSED') {
      return res.status(409).json({
        error: 'Passed case report is only available after the Court marks the case as Passed (Win).',
      });
    }

    const evRows = getEvidenceByCase.all(caseId);
    const allSteps = [];
    const evidenceList = evRows.map((ev) => {
      const entries = getCustodyEntries.all(ev.id);
      const chain = verifyChain(entries, ev.sha256, config.serverSecret);
      for (const e of entries) {
        allSteps.push({
          evidenceId: ev.id,
          fileName: ev.file_name,
          seq: e.seq,
          action: e.action,
          fromName: e.from_name || null,
          fromRole: e.from_role || null,
          toName: e.to_name || null,
          toRole: e.to_role || null,
          hashPrefix: hashPrefix(e.entry_hash, 12),
          ts: e.ts,
        });
      }
      return {
        id: ev.id,
        fileName: ev.file_name,
        size: ev.size,
        mime: ev.mime,
        sha256: ev.sha256,
        holderName: ev.holder_name,
        holderRole: ev.holder_role,
        reviewStatus: ev.review_status,
        createdAt: ev.created_at,
        chain,
      };
    });

    allSteps.sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts) || a.seq - b.seq);

    return res.json({
      report: {
        caseId: targetCase.id,
        caseTitle: targetCase.title,
        status: targetCase.status,
        createdAt: targetCase.created_at,
        closedAt: targetCase.closed_at,
        closedByName: targetCase.closed_by_name || 'Court',
        closedByRole: targetCase.closed_by_role || 'COURT',
        evidence: evidenceList,
        steps: allSteps,
      },
    });
  });

  return router;
}
