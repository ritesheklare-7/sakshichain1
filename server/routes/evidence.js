import crypto from 'node:crypto';
import express from 'express';
import {
  uploadEvidenceSchema,
  transferEvidenceSchema,
  courtVerdictSchema,
  uuidSchema,
  sanitizeDisplayText,
} from '../schemas.js';
import {
  computeEntryHash,
  signEntryHash,
  verifyChain,
  maskName,
  hashPrefix,
} from '../crypto.js';
import { getAllowedRecipients } from '../workflow.js';
import { buildRequireAuth, validateBody } from '../middleware.js';

export function computeGapInfo(evidence, entries, ackTimeoutMin) {
  if (evidence.status !== 'PENDING_ACK') {
    return { isGap: false, minutesPending: 0, timeoutMin: ackTimeoutMin, pendingSince: null, pendingToUserId: null };
  }
  const lastTransfer = [...entries].reverse().find((e) => e.action === 'TRANSFER');
  if (!lastTransfer) {
    return { isGap: false, minutesPending: 0, timeoutMin: ackTimeoutMin, pendingSince: null, pendingToUserId: null };
  }
  const elapsedMs = Math.max(0, Date.now() - Date.parse(lastTransfer.ts));
  const minutesPending = Math.floor(elapsedMs / 60000);
  return {
    isGap: elapsedMs >= ackTimeoutMin * 60 * 1000,
    minutesPending,
    timeoutMin: ackTimeoutMin,
    pendingSince: lastTransfer.ts,
    pendingToUserId: lastTransfer.to_user,
  };
}

export function buildEvidenceRouter(db, config) {
  const router = express.Router();
  const requireAuth = buildRequireAuth(db, config);

  const getCaseById = db.prepare('SELECT id, title, owner_id, status, closed_by, closed_at, created_at FROM cases WHERE id = ?');
  const checkCaseAccess = db.prepare(`
    SELECT 1 AS ok
    FROM cases c
    LEFT JOIN evidence e ON e.case_id = c.id
    LEFT JOIN custody_log l ON l.evidence_id = e.id
    WHERE c.id = ?
      AND (c.owner_id = ? OR e.holder_id = ? OR l.from_user = ? OR l.to_user = ?)
    LIMIT 1
  `);
  const checkEvidenceAccess = db.prepare(`
    SELECT 1 AS ok
    FROM evidence e
    JOIN cases c ON c.id = e.case_id
    LEFT JOIN custody_log l ON l.evidence_id = e.id
    WHERE e.id = ?
      AND (c.owner_id = ? OR e.holder_id = ? OR l.from_user = ? OR l.to_user = ?)
    LIMIT 1
  `);

  const listAccessibleEvidence = db.prepare(`
    SELECT DISTINCT e.*, c.title AS case_title, c.owner_id AS case_owner_id,
           c.status AS case_status, c.closed_at AS case_closed_at,
           cu.name AS case_closed_by_name,
           u.name AS holder_name, u.role AS holder_role
    FROM evidence e
    JOIN cases c ON c.id = e.case_id
    JOIN users u ON u.id = e.holder_id
    LEFT JOIN users cu ON cu.id = c.closed_by
    LEFT JOIN custody_log l ON l.evidence_id = e.id
    WHERE (c.owner_id = ? OR e.holder_id = ? OR l.from_user = ? OR l.to_user = ?)
      AND NOT EXISTS (
        SELECT 1 FROM user_cleared_cases uc WHERE uc.user_id = ? AND uc.case_id = c.id
      )
    ORDER BY e.created_at DESC
  `);

  const getEvidenceById = db.prepare(`
    SELECT e.*, c.title AS case_title, c.owner_id AS case_owner_id,
           c.status AS case_status, c.closed_at AS case_closed_at,
           cu.name AS case_closed_by_name,
           u.name AS holder_name, u.role AS holder_role
    FROM evidence e
    JOIN cases c ON c.id = e.case_id
    JOIN users u ON u.id = e.holder_id
    LEFT JOIN users cu ON cu.id = c.closed_by
    WHERE e.id = ?
  `);

  const getCustodyEntries = db.prepare(`
    SELECT l.*,
           fu.name AS from_name, fu.role AS from_role,
           tu.name AS to_name, tu.role AS to_role
    FROM custody_log l
    LEFT JOIN users fu ON fu.id = l.from_user
    LEFT JOIN users tu ON tu.id = l.to_user
    WHERE l.evidence_id = ?
    ORDER BY l.seq ASC
  `);

  const getUserById = db.prepare('SELECT id, name, role FROM users WHERE id = ?');

  const insertEvidence = db.prepare(`
    INSERT INTO evidence (id, case_id, file_name, size, mime, sha256, holder_id, status, review_status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'NONE', ?)
  `);

  const insertLog = db.prepare(`
    INSERT INTO custody_log (id, evidence_id, seq, action, from_user, to_user, prev_hash, entry_hash, sig, ts)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const updateEvidenceOnTransfer = db.prepare(`
    UPDATE evidence SET status = 'PENDING_ACK', review_status = ? WHERE id = ? AND status = 'ACTIVE' AND holder_id = ?
  `);

  const updateEvidenceOnAck = db.prepare(`
    UPDATE evidence SET holder_id = ?, status = 'ACTIVE' WHERE id = ? AND status = 'PENDING_ACK'
  `);

  const updateEvidenceReviewStatus = db.prepare(`
    UPDATE evidence SET review_status = ? WHERE id = ?
  `);

  const updateAllCaseEvidenceReview = db.prepare(`
    UPDATE evidence SET review_status = ? WHERE case_id = ?
  `);

  const closeCaseStmt = db.prepare(`
    UPDATE cases SET status = ?, closed_by = ?, closed_at = ? WHERE id = ? AND status = 'OPEN'
  `);

  const getPendingForUser = (userId) => {
    const candidates = db
      .prepare(`
        SELECT DISTINCT e.*, c.title AS case_title, c.status AS case_status,
               u.name AS holder_name, u.role AS holder_role
        FROM evidence e
        JOIN cases c ON c.id = e.case_id
        JOIN users u ON u.id = e.holder_id
        JOIN custody_log l ON l.evidence_id = e.id
        WHERE e.status = 'PENDING_ACK'
          AND c.status = 'OPEN'
          AND l.action = 'TRANSFER'
          AND l.to_user = ?
          AND l.seq = (SELECT MAX(seq) FROM custody_log WHERE evidence_id = e.id)
          AND NOT EXISTS (
            SELECT 1 FROM user_cleared_cases uc WHERE uc.user_id = ? AND uc.case_id = c.id
          )
        ORDER BY l.ts ASC
      `)
      .all(userId, userId);

    return candidates.map((row) => {
      const entries = getCustodyEntries.all(row.id);
      const gap = computeGapInfo(row, entries, config.ackTimeoutMin);
      const lastTransfer = [...entries].reverse().find((e) => e.action === 'TRANSFER');
      return {
        id: row.id,
        caseId: row.case_id,
        caseTitle: row.case_title,
        caseStatus: row.case_status,
        reviewStatus: row.review_status,
        fileName: row.file_name,
        size: row.size,
        mime: row.mime,
        sha256Prefix: hashPrefix(row.sha256, 12),
        fromName: lastTransfer?.from_name || row.holder_name,
        fromRole: lastTransfer?.from_role || row.holder_role,
        sentAt: lastTransfer?.ts || row.created_at,
        gap,
      };
    });
  };

  router.get('/dashboard', requireAuth, (req, res) => {
    const uid = req.user.id;
    const allRows = listAccessibleEvidence.all(uid, uid, uid, uid, uid);
    const pendingAcks = getPendingForUser(uid);

    const alerts = [];
    let brokenChainCount = 0;
    let custodyGapCount = 0;
    let closedCasesCount = 0;
    const seenClosedCases = new Set();
    const activity = [];

    for (const row of allRows) {
      const entries = getCustodyEntries.all(row.id);
      const chain = verifyChain(entries, row.sha256, config.serverSecret);
      const gap = computeGapInfo(row, entries, config.ackTimeoutMin);

      if (row.case_status !== 'OPEN' && !seenClosedCases.has(row.case_id)) {
        seenClosedCases.add(row.case_id);
        closedCasesCount += 1;
      }

      if (!chain.intact) {
        brokenChainCount += 1;
        alerts.push({
          type: 'CHAIN_BROKEN',
          evidenceId: row.id,
          caseTitle: row.case_title,
          fileName: row.file_name,
          brokenAtSeq: chain.brokenAtSeq,
          message: `Chain integrity broken at entry #${chain.brokenAtSeq} for ${row.file_name}.`,
        });
      }

      if (row.case_status === 'OPEN' && gap.isGap) {
        custodyGapCount += 1;
        const lastTransfer = [...entries].reverse().find((e) => e.action === 'TRANSFER');
        alerts.push({
          type: 'CUSTODY_GAP',
          evidenceId: row.id,
          caseTitle: row.case_title,
          fileName: row.file_name,
          minutesPending: gap.minutesPending,
          timeoutMin: gap.timeoutMin,
          message: `Custody gap: awaiting acknowledgement for ${gap.minutesPending} min (limit ${gap.timeoutMin} min).`,
          toName: lastTransfer?.to_name || null,
        });
      }

      if (row.case_status === 'OPEN' && row.review_status === 'EVIDENCE_FAILED') {
        alerts.push({
          type: 'EVIDENCE_FAILED',
          evidenceId: row.id,
          caseTitle: row.case_title,
          fileName: row.file_name,
          message: `Marked as Not Correct Evidence. Return to predecessor for review.`,
        });
      }

      for (const entry of entries) {
        activity.push({
          id: entry.id,
          evidenceId: row.id,
          caseTitle: row.case_title,
          caseStatus: row.case_status,
          fileName: row.file_name,
          action: entry.action,
          fromName: entry.from_name,
          toName: entry.to_name,
          hashPrefix: hashPrefix(entry.entry_hash, 10),
          ts: entry.ts,
        });
      }
    }

    activity.sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts));

    return res.json({
      stats: {
        myEvidenceCount: allRows.length,
        pendingAcksCount: pendingAcks.length,
        custodyGapCount,
        brokenChainCount,
        closedCasesCount,
      },
      pendingAcks,
      alerts,
      recentActivity: activity.slice(0, 8),
      ackTimeoutMin: config.ackTimeoutMin,
    });
  });

  router.get('/pending', requireAuth, (req, res) => {
    const items = getPendingForUser(req.user.id);
    return res.json({ pending: items });
  });

  router.get('/', requireAuth, (req, res) => {
    const uid = req.user.id;
    const rows = listAccessibleEvidence.all(uid, uid, uid, uid, uid);

    const items = rows.map((row) => {
      const entries = getCustodyEntries.all(row.id);
      const chain = verifyChain(entries, row.sha256, config.serverSecret);
      const gap = computeGapInfo(row, entries, config.ackTimeoutMin);
      const lastTransfer = [...entries].reverse().find((e) => e.action === 'TRANSFER');
      const isPendingForMe =
        row.case_status === 'OPEN' && row.status === 'PENDING_ACK' && lastTransfer?.to_user === uid;

      return {
        id: row.id,
        caseId: row.case_id,
        caseTitle: row.case_title,
        caseStatus: row.case_status,
        caseClosedAt: row.case_closed_at || null,
        caseClosedByName: row.case_closed_by_name || null,
        reviewStatus: row.review_status,
        fileName: row.file_name,
        size: row.size,
        mime: row.mime,
        sha256: row.sha256,
        sha256Prefix: hashPrefix(row.sha256, 12),
        holderId: row.holder_id,
        holderName: row.holder_name,
        holderRole: row.holder_role,
        status: row.status,
        createdAt: row.created_at,
        chain,
        gap,
        isPendingForMe,
        canTransfer: row.case_status === 'OPEN' && row.status === 'ACTIVE' && row.holder_id === uid,
      };
    });

    return res.json({ evidence: items });
  });

  router.post('/', requireAuth, validateBody(uploadEvidenceSchema), (req, res) => {
    const { caseId, size, mime, sha256 } = req.validated;
    const fileName = sanitizeDisplayText(req.validated.fileName);

    const targetCase = getCaseById.get(caseId);
    if (!targetCase) {
      return res.status(404).json({ error: 'Selected case was not found.' });
    }

    const canAccessCase = checkCaseAccess.get(caseId, req.user.id, req.user.id, req.user.id, req.user.id);
    if (!canAccessCase) {
      return res.status(403).json({ error: 'You do not have access to this case.' });
    }

    if (targetCase.status !== 'OPEN') {
      return res.status(409).json({ error: 'Cannot upload new evidence to a closed case.' });
    }

    const evidenceId = crypto.randomUUID();
    const ts = new Date().toISOString();

    const entryHash = computeEntryHash({
      evidence_id: evidenceId,
      seq: 1,
      action: 'UPLOAD',
      from: req.user.id,
      to: null,
      file_sha256: sha256,
      ts,
      prev_hash: 'GENESIS',
    });
    const sig = signEntryHash(entryHash, config.serverSecret);

    const tx = db.transaction(() => {
      insertEvidence.run(evidenceId, caseId, fileName, size, mime, sha256, req.user.id, 'ACTIVE', ts);
      insertLog.run(crypto.randomUUID(), evidenceId, 1, 'UPLOAD', req.user.id, null, 'GENESIS', entryHash, sig, ts);
    });
    tx();

    return res.status(201).json({
      evidence: {
        id: evidenceId,
        caseId,
        caseTitle: targetCase.title,
        caseStatus: targetCase.status,
        reviewStatus: 'NONE',
        fileName,
        size,
        mime,
        sha256,
        status: 'ACTIVE',
        createdAt: ts,
      },
    });
  });

  // Allowed role-based transfer recipients (immediate next / immediate previous only)
  router.get('/:id/recipients', requireAuth, (req, res) => {
    const parsedId = uuidSchema.safeParse(req.params.id);
    if (!parsedId.success) {
      return res.status(400).json({ error: 'Invalid evidence ID.' });
    }
    const evidenceId = parsedId.data;
    const uid = req.user.id;

    const row = getEvidenceById.get(evidenceId);
    if (!row) {
      return res.status(404).json({ error: 'Evidence item not found.' });
    }
    const allowed = checkEvidenceAccess.get(evidenceId, uid, uid, uid, uid);
    if (!allowed) {
      return res.status(403).json({ error: 'You do not have permission to view this evidence.' });
    }

    const entries = getCustodyEntries.all(evidenceId);
    const info = getAllowedRecipients(db, row, entries, req.user);
    return res.json({
      ...info,
      reviewStatus: row.review_status,
      caseStatus: row.case_status,
    });
  });

  router.get('/:id', requireAuth, (req, res) => {
    const parsedId = uuidSchema.safeParse(req.params.id);
    if (!parsedId.success) {
      return res.status(400).json({ error: 'Invalid evidence ID.' });
    }
    const evidenceId = parsedId.data;
    const uid = req.user.id;

    const row = getEvidenceById.get(evidenceId);
    if (!row) {
      return res.status(404).json({ error: 'Evidence item not found.' });
    }

    const allowed = checkEvidenceAccess.get(evidenceId, uid, uid, uid, uid);
    if (!allowed) {
      return res.status(403).json({ error: 'You do not have permission to view this evidence.' });
    }

    const entries = getCustodyEntries.all(evidenceId);
    const chain = verifyChain(entries, row.sha256, config.serverSecret);
    const gap = computeGapInfo(row, entries, config.ackTimeoutMin);
    const lastTransfer = [...entries].reverse().find((e) => e.action === 'TRANSFER');
    const isPendingForMe =
      row.case_status === 'OPEN' && row.status === 'PENDING_ACK' && lastTransfer?.to_user === uid;

    const isActiveHolder = row.case_status === 'OPEN' && row.status === 'ACTIVE' && row.holder_id === uid;
    const canMarkFailed = isActiveHolder && (req.user.role === 'LAWYER' || req.user.role === 'LAB') && row.review_status !== 'EVIDENCE_FAILED';
    const canCourtDecide = isActiveHolder && req.user.role === 'COURT';
    const recipientInfo = isActiveHolder
      ? getAllowedRecipients(db, row, entries, req.user)
      : { recipients: [], nextAllowed: false, prevRole: null, nextRole: null };

    const timeline = entries.map((e) => ({
      seq: e.seq,
      action: e.action,
      fromName: e.from_name || null,
      fromRole: e.from_role || null,
      fromMasked: e.from_name ? maskName(e.from_name) : null,
      toName: e.to_name || null,
      toRole: e.to_role || null,
      toMasked: e.to_name ? maskName(e.to_name) : null,
      hashPrefix: hashPrefix(e.entry_hash, 12),
      prevHashPrefix: e.prev_hash === 'GENESIS' ? 'GENESIS' : hashPrefix(e.prev_hash, 12),
      ts: e.ts,
      isBroken: !chain.intact && e.seq === chain.brokenAtSeq,
    }));

    return res.json({
      evidence: {
        id: row.id,
        caseId: row.case_id,
        caseTitle: row.case_title,
        caseStatus: row.case_status,
        caseClosedAt: row.case_closed_at || null,
        caseClosedByName: row.case_closed_by_name || null,
        reviewStatus: row.review_status,
        fileName: row.file_name,
        size: row.size,
        mime: row.mime,
        sha256: row.sha256,
        holderId: row.holder_id,
        holderName: row.holder_name,
        holderRole: row.holder_role,
        status: row.status,
        createdAt: row.created_at,
        chain,
        gap,
        canTransfer: isActiveHolder && recipientInfo.recipients.length > 0,
        canMarkFailed,
        canCourtDecide,
        canAck: isPendingForMe,
        transferPolicy: {
          nextAllowed: recipientInfo.nextAllowed,
          nextRole: recipientInfo.nextRole,
          prevRole: recipientInfo.prevRole,
        },
        timeline,
      },
    });
  });

  router.post('/:id/transfer', requireAuth, validateBody(transferEvidenceSchema), (req, res) => {
    const parsedId = uuidSchema.safeParse(req.params.id);
    if (!parsedId.success) {
      return res.status(400).json({ error: 'Invalid evidence ID.' });
    }
    const evidenceId = parsedId.data;
    const { toUserId } = req.validated;
    const uid = req.user.id;

    const row = getEvidenceById.get(evidenceId);
    if (!row) {
      return res.status(404).json({ error: 'Evidence item not found.' });
    }
    if (row.holder_id !== uid) {
      return res.status(403).json({ error: 'Only the current holder can transfer this evidence.' });
    }
    if (row.case_status !== 'OPEN') {
      return res.status(409).json({ error: 'This case is already closed and cannot be transferred.' });
    }
    if (toUserId === uid) {
      return res.status(400).json({ error: 'Choose a different registered user to transfer to.' });
    }
    if (row.status !== 'ACTIVE') {
      return res.status(409).json({ error: 'This evidence already has a pending transfer.' });
    }

    const recipient = getUserById.get(toUserId);
    if (!recipient) {
      return res.status(404).json({ error: 'Selected recipient was not found.' });
    }

    const entriesBefore = getCustodyEntries.all(evidenceId);
    const { recipients } = getAllowedRecipients(db, row, entriesBefore, req.user);
    if (!recipients.some((r) => r.id === toUserId)) {
      return res.status(403).json({
        error:
          row.review_status === 'EVIDENCE_FAILED'
            ? 'Evidence is marked as not correct. You can only return it to the immediate previous step.'
            : 'Transfer direction is not allowed for your role in the chain of custody.',
      });
    }

    // When an INVESTIGATOR re-submits returned evidence to a LAWYER, reset active review flag
    // (the historical MARK_FAILED record remains permanently in the append-only custody_log).
    const nextReviewStatus =
      req.user.role === 'INVESTIGATOR' && row.review_status === 'EVIDENCE_FAILED'
        ? 'NONE'
        : row.review_status;

    const ts = new Date().toISOString();

    const tx = db.transaction(() => {
      const updated = updateEvidenceOnTransfer.run(nextReviewStatus, evidenceId, uid);
      if (updated.changes !== 1) {
        throw Object.assign(new Error('CONFLICT'), { statusCode: 409 });
      }
      const entries = getCustodyEntries.all(evidenceId);
      const last = entries[entries.length - 1];
      const nextSeq = (last?.seq || 0) + 1;
      const prevHash = last ? last.entry_hash : 'GENESIS';

      const entryHash = computeEntryHash({
        evidence_id: evidenceId,
        seq: nextSeq,
        action: 'TRANSFER',
        from: uid,
        to: toUserId,
        file_sha256: row.sha256,
        ts,
        prev_hash: prevHash,
      });
      const sig = signEntryHash(entryHash, config.serverSecret);
      insertLog.run(crypto.randomUUID(), evidenceId, nextSeq, 'TRANSFER', uid, toUserId, prevHash, entryHash, sig, ts);
      return { seq: nextSeq, entryHash };
    });

    try {
      const result = tx();
      return res.json({
        ok: true,
        status: 'PENDING_ACK',
        reviewStatus: nextReviewStatus,
        seq: result.seq,
        toUser: { id: recipient.id, name: recipient.name, role: recipient.role },
      });
    } catch (err) {
      if (err.statusCode === 409) {
        return res.status(409).json({ error: 'Evidence transfer state changed. Refresh and try again.' });
      }
      throw err;
    }
  });

  // LAWYER / LAB: Mark evidence as Not Correct Evidence (red), blocking forward transfer
  router.post('/:id/mark-failed', requireAuth, (req, res) => {
    const parsedId = uuidSchema.safeParse(req.params.id);
    if (!parsedId.success) {
      return res.status(400).json({ error: 'Invalid evidence ID.' });
    }
    const evidenceId = parsedId.data;
    const uid = req.user.id;

    const row = getEvidenceById.get(evidenceId);
    if (!row) {
      return res.status(404).json({ error: 'Evidence item not found.' });
    }
    if (row.holder_id !== uid) {
      return res.status(403).json({ error: 'Only the current holder can flag this evidence.' });
    }
    if (req.user.role !== 'LAWYER' && req.user.role !== 'LAB') {
      return res.status(403).json({ error: 'Only LAWYER or LAB roles can flag evidence for return.' });
    }
    if (row.case_status !== 'OPEN') {
      return res.status(409).json({ error: 'This case is already closed.' });
    }
    if (row.status !== 'ACTIVE') {
      return res.status(409).json({ error: 'Acknowledge or finish pending transfer first.' });
    }

    const ts = new Date().toISOString();
    const tx = db.transaction(() => {
      updateEvidenceReviewStatus.run('EVIDENCE_FAILED', evidenceId);
      const entries = getCustodyEntries.all(evidenceId);
      const last = entries[entries.length - 1];
      const nextSeq = (last?.seq || 0) + 1;
      const prevHash = last ? last.entry_hash : 'GENESIS';

      const entryHash = computeEntryHash({
        evidence_id: evidenceId,
        seq: nextSeq,
        action: 'MARK_FAILED',
        from: uid,
        to: uid,
        file_sha256: row.sha256,
        ts,
        prev_hash: prevHash,
      });
      const sig = signEntryHash(entryHash, config.serverSecret);
      insertLog.run(crypto.randomUUID(), evidenceId, nextSeq, 'MARK_FAILED', uid, uid, prevHash, entryHash, sig, ts);
      return { seq: nextSeq };
    });

    const result = tx();
    return res.json({
      ok: true,
      reviewStatus: 'EVIDENCE_FAILED',
      seq: result.seq,
    });
  });

  // COURT: Close case as PASSED (win, green) or FAILED (evidence failed & closed, red)
  router.post('/:id/court-verdict', requireAuth, validateBody(courtVerdictSchema), (req, res) => {
    const parsedId = uuidSchema.safeParse(req.params.id);
    if (!parsedId.success) {
      return res.status(400).json({ error: 'Invalid evidence ID.' });
    }
    const evidenceId = parsedId.data;
    const { verdict } = req.validated;
    const uid = req.user.id;

    const row = getEvidenceById.get(evidenceId);
    if (!row) {
      return res.status(404).json({ error: 'Evidence item not found.' });
    }
    if (req.user.role !== 'COURT') {
      return res.status(403).json({ error: 'Only the COURT role can close a case with a final verdict.' });
    }
    if (row.holder_id !== uid) {
      return res.status(403).json({ error: 'Only the Court currently holding this evidence can issue the verdict.' });
    }
    if (row.case_status !== 'OPEN') {
      return res.status(409).json({ error: 'This case has already been closed.' });
    }
    if (row.status !== 'ACTIVE') {
      return res.status(409).json({ error: 'Acknowledge receipt before issuing a verdict.' });
    }

    const newCaseStatus = verdict === 'PASSED' ? 'CLOSED_PASSED' : 'CLOSED_FAILED';
    const newReviewStatus = verdict === 'PASSED' ? 'VERIFIED_PASSED' : 'EVIDENCE_FAILED';
    const logAction = verdict === 'PASSED' ? 'CASE_CLOSED_PASSED' : 'CASE_CLOSED_FAILED';
    const ts = new Date().toISOString();

    const tx = db.transaction(() => {
      const updatedCase = closeCaseStmt.run(newCaseStatus, uid, ts, row.case_id);
      if (updatedCase.changes !== 1) {
        throw Object.assign(new Error('CONFLICT'), { statusCode: 409 });
      }
      updateAllCaseEvidenceReview.run(newReviewStatus, row.case_id);

      const entries = getCustodyEntries.all(evidenceId);
      const last = entries[entries.length - 1];
      const nextSeq = (last?.seq || 0) + 1;
      const prevHash = last ? last.entry_hash : 'GENESIS';

      const entryHash = computeEntryHash({
        evidence_id: evidenceId,
        seq: nextSeq,
        action: logAction,
        from: uid,
        to: uid,
        file_sha256: row.sha256,
        ts,
        prev_hash: prevHash,
      });
      const sig = signEntryHash(entryHash, config.serverSecret);
      insertLog.run(crypto.randomUUID(), evidenceId, nextSeq, logAction, uid, uid, prevHash, entryHash, sig, ts);
      return { seq: nextSeq };
    });

    try {
      const result = tx();
      return res.json({
        ok: true,
        caseStatus: newCaseStatus,
        reviewStatus: newReviewStatus,
        seq: result.seq,
      });
    } catch (err) {
      if (err.statusCode === 409) {
        return res.status(409).json({ error: 'This case was already closed.' });
      }
      throw err;
    }
  });

  router.post('/:id/ack', requireAuth, (req, res) => {
    const parsedId = uuidSchema.safeParse(req.params.id);
    if (!parsedId.success) {
      return res.status(400).json({ error: 'Invalid evidence ID.' });
    }
    const evidenceId = parsedId.data;
    const uid = req.user.id;

    const row = getEvidenceById.get(evidenceId);
    if (!row) {
      return res.status(404).json({ error: 'Evidence item not found.' });
    }
    if (row.case_status !== 'OPEN') {
      return res.status(409).json({ error: 'This case is closed.' });
    }
    if (row.status !== 'PENDING_ACK') {
      return res.status(409).json({ error: 'This evidence is not awaiting acknowledgement.' });
    }

    const entries = getCustodyEntries.all(evidenceId);
    const last = [...entries].reverse().find((e) => e.action === 'TRANSFER');
    const latest = entries[entries.length - 1];
    if (!last || latest?.action !== 'TRANSFER' || last.to_user !== uid) {
      return res.status(403).json({ error: 'Only the designated receiver can acknowledge this transfer.' });
    }

    const ts = new Date().toISOString();

    const tx = db.transaction(() => {
      const updated = updateEvidenceOnAck.run(uid, evidenceId);
      if (updated.changes !== 1) {
        throw Object.assign(new Error('CONFLICT'), { statusCode: 409 });
      }
      const nextSeq = latest.seq + 1;
      const prevHash = latest.entry_hash;
      const entryHash = computeEntryHash({
        evidence_id: evidenceId,
        seq: nextSeq,
        action: 'ACK',
        from: last.from_user,
        to: uid,
        file_sha256: row.sha256,
        ts,
        prev_hash: prevHash,
      });
      const sig = signEntryHash(entryHash, config.serverSecret);
      insertLog.run(crypto.randomUUID(), evidenceId, nextSeq, 'ACK', last.from_user, uid, prevHash, entryHash, sig, ts);
      return { seq: nextSeq };
    });

    try {
      const result = tx();
      return res.json({ ok: true, status: 'ACTIVE', seq: result.seq });
    } catch (err) {
      if (err.statusCode === 409) {
        return res.status(409).json({ error: 'Evidence state changed. Refresh and try again.' });
      }
      throw err;
    }
  });

  // Explicit 405 on any attempt to modify or delete custody logs
  router.all('/:id/custody', (_req, res) => {
    return res.status(405).json({ error: 'Custody log is append-only and cannot be modified.' });
  });
  router.all('/:id/custody/:logId', (_req, res) => {
    return res.status(405).json({ error: 'Custody log is append-only and cannot be modified.' });
  });

  return router;
}
