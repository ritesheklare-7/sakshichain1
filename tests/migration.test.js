import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { initDb } from '../server/db.js';
import { computeEntryHash, signEntryHash, verifyChain, sha256Hex } from '../server/crypto.js';

const SECRET = 'migration-test-hmac-secret-32-bytes-ok';

describe('database migration from v1 schema', () => {
  it('migrates old DB without crashing, preserves hashes/sigs, rebuilds custody_log CHECK, and keeps append-only triggers', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sakshi-mig-'));
    const dbPath = path.join(tmpDir, 'old-v1.db');

    try {
      // Create legacy v1 schema (no cases.status/closed_by/closed_at, no evidence.review_status, old CHECK constraint)
      const oldDb = new Database(dbPath);
      oldDb.pragma('foreign_keys = ON');
      oldDb.exec(`
        CREATE TABLE users (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          email TEXT NOT NULL UNIQUE COLLATE NOCASE,
          pass_hash TEXT NOT NULL,
          role TEXT NOT NULL CHECK(role IN ('INVESTIGATOR', 'LAWYER', 'LAB', 'COURT')),
          created_at TEXT NOT NULL
        );

        CREATE TABLE cases (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          owner_id TEXT NOT NULL,
          created_at TEXT NOT NULL,
          FOREIGN KEY (owner_id) REFERENCES users(id)
        );

        CREATE TABLE evidence (
          id TEXT PRIMARY KEY,
          case_id TEXT NOT NULL,
          file_name TEXT NOT NULL,
          size INTEGER NOT NULL,
          mime TEXT NOT NULL,
          sha256 TEXT NOT NULL,
          holder_id TEXT NOT NULL,
          status TEXT NOT NULL CHECK(status IN ('ACTIVE', 'PENDING_ACK')),
          created_at TEXT NOT NULL,
          FOREIGN KEY (case_id) REFERENCES cases(id),
          FOREIGN KEY (holder_id) REFERENCES users(id)
        );

        CREATE TABLE custody_log (
          id TEXT PRIMARY KEY,
          evidence_id TEXT NOT NULL,
          seq INTEGER NOT NULL,
          action TEXT NOT NULL CHECK(action IN ('UPLOAD', 'TRANSFER', 'ACK')),
          from_user TEXT,
          to_user TEXT,
          prev_hash TEXT NOT NULL,
          entry_hash TEXT NOT NULL,
          sig TEXT NOT NULL,
          ts TEXT NOT NULL,
          UNIQUE(evidence_id, seq),
          FOREIGN KEY (evidence_id) REFERENCES evidence(id),
          FOREIGN KEY (from_user) REFERENCES users(id),
          FOREIGN KEY (to_user) REFERENCES users(id)
        );

        CREATE TRIGGER custody_log_no_update
        BEFORE UPDATE ON custody_log
        BEGIN
          SELECT RAISE(ABORT, 'custody_log is append-only: UPDATE is forbidden');
        END;

        CREATE TRIGGER custody_log_no_delete
        BEFORE DELETE ON custody_log
        BEGIN
          SELECT RAISE(ABORT, 'custody_log is append-only: DELETE is forbidden');
        END;
      `);

      const uid = '11111111-1111-4111-8111-111111111111';
      const cid = '22222222-2222-4222-8222-222222222222';
      const eid = '33333333-3333-4333-8333-333333333333';
      const ts1 = '2026-12-01T10:00:00.000Z';
      const fileHash = sha256Hex('legacy-v1-dummy-file');

      oldDb.prepare('INSERT INTO users VALUES (?, ?, ?, ?, ?, ?)').run(
        uid, 'Legacy Inv', 'legacy@example.com', '$2a$04$dummyhashvaluehere0000000000000000000000000000000000', 'INVESTIGATOR', ts1
      );
      oldDb.prepare('INSERT INTO cases VALUES (?, ?, ?, ?)').run(cid, 'Legacy Case', uid, ts1);
      oldDb.prepare('INSERT INTO evidence VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
        eid, cid, 'legacy.pdf', 1234, 'application/pdf', fileHash, uid, 'ACTIVE', ts1
      );

      const h1 = computeEntryHash({
        evidence_id: eid,
        seq: 1,
        action: 'UPLOAD',
        from: uid,
        to: null,
        file_sha256: fileHash,
        ts: ts1,
        prev_hash: 'GENESIS',
      });
      const sig1 = signEntryHash(h1, SECRET);
      oldDb.prepare('INSERT INTO custody_log VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
        '44444444-4444-4444-8444-444444444444', eid, 1, 'UPLOAD', uid, null, 'GENESIS', h1, sig1, ts1
      );
      oldDb.close();

      // Run migration via initDb
      const migrated = initDb(dbPath);
      try {
        // New columns exist with expected defaults
        const migratedCase = migrated.prepare('SELECT status, closed_by, closed_at FROM cases WHERE id = ?').get(cid);
        expect(migratedCase).toEqual({ status: 'OPEN', closed_by: null, closed_at: null });

        const migratedEv = migrated.prepare('SELECT review_status FROM evidence WHERE id = ?').get(eid);
        expect(migratedEv.review_status).toBe('NONE');

        // Existing custody_log rows are preserved with valid hash & HMAC signature
        const entries = migrated.prepare('SELECT * FROM custody_log WHERE evidence_id = ? ORDER BY seq ASC').all(eid);
        expect(entries).toHaveLength(1);
        const chainCheck = verifyChain(entries, fileHash, SECRET);
        expect(chainCheck).toEqual({ intact: true, brokenAtSeq: null, reason: null });

        // Rebuilt CHECK constraint now accepts MARK_FAILED, CASE_CLOSED_FAILED, CASE_CLOSED_PASSED
        const ts2 = '2026-12-01T10:05:00.000Z';
        const h2 = computeEntryHash({
          evidence_id: eid, seq: 2, action: 'MARK_FAILED', from: uid, to: uid, file_sha256: fileHash, ts: ts2, prev_hash: h1,
        });
        migrated.prepare('INSERT INTO custody_log VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
          '55555555-5555-4555-8555-555555555555', eid, 2, 'MARK_FAILED', uid, uid, h1, h2, signEntryHash(h2, SECRET), ts2
        );

        const ts3 = '2026-12-01T10:06:00.000Z';
        const h3 = computeEntryHash({
          evidence_id: eid, seq: 3, action: 'CASE_CLOSED_PASSED', from: uid, to: uid, file_sha256: fileHash, ts: ts3, prev_hash: h2,
        });
        migrated.prepare('INSERT INTO custody_log VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
          '66666666-6666-4666-8666-666666666666', eid, 3, 'CASE_CLOSED_PASSED', uid, uid, h2, h3, signEntryHash(h3, SECRET), ts3
        );

        const allEntries = migrated.prepare('SELECT * FROM custody_log WHERE evidence_id = ? ORDER BY seq ASC').all(eid);
        expect(allEntries).toHaveLength(3);
        expect(verifyChain(allEntries, fileHash, SECRET).intact).toBe(true);

        // Append-only triggers MUST still be active after rebuild
        expect(() => migrated.prepare("UPDATE custody_log SET action = 'ACK'").run()).toThrow(/append-only/i);
        expect(() => migrated.prepare('DELETE FROM custody_log').run()).toThrow(/append-only/i);

        // Foreign keys clean
        expect(migrated.pragma('foreign_key_check')).toEqual([]);
      } finally {
        migrated.close();
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
