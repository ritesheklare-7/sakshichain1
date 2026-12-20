import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

const CUSTODY_LOG_DDL = `
  id TEXT PRIMARY KEY,
  evidence_id TEXT NOT NULL,
  seq INTEGER NOT NULL CHECK(seq >= 1),
  action TEXT NOT NULL CHECK(action IN ('UPLOAD', 'TRANSFER', 'ACK', 'MARK_FAILED', 'CASE_CLOSED_FAILED', 'CASE_CLOSED_PASSED')),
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
`;

const APPEND_ONLY_TRIGGERS_SQL = `
  CREATE TRIGGER IF NOT EXISTS custody_log_no_update
  BEFORE UPDATE ON custody_log
  BEGIN
    SELECT RAISE(ABORT, 'custody_log is append-only: UPDATE is forbidden');
  END;

  CREATE TRIGGER IF NOT EXISTS custody_log_no_delete
  BEFORE DELETE ON custody_log
  BEGIN
    SELECT RAISE(ABORT, 'custody_log is append-only: DELETE is forbidden');
  END;
`;

function columnExists(db, table, col) {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all();
  return rows.some((r) => r.name === col);
}

function migrateCustodyLogIfNeeded(db) {
  const row = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'custody_log'")
    .get();
  if (!row || !row.sql) return;

  const sql = row.sql;
  const needsRebuild =
    !sql.includes('MARK_FAILED') ||
    !sql.includes('CASE_CLOSED_FAILED') ||
    !sql.includes('CASE_CLOSED_PASSED');

  if (!needsRebuild) return;

  db.pragma('foreign_keys = OFF');
  try {
    const rebuild = db.transaction(() => {
      db.exec('DROP TRIGGER IF EXISTS custody_log_no_update;');
      db.exec('DROP TRIGGER IF EXISTS custody_log_no_delete;');
      db.exec('DROP TABLE IF EXISTS custody_log_new;');
      db.exec(`CREATE TABLE custody_log_new (${CUSTODY_LOG_DDL});`);
      db.exec(`
        INSERT INTO custody_log_new (id, evidence_id, seq, action, from_user, to_user, prev_hash, entry_hash, sig, ts)
        SELECT id, evidence_id, seq, action, from_user, to_user, prev_hash, entry_hash, sig, ts
        FROM custody_log;
      `);
      db.exec('DROP TABLE custody_log;');
      db.exec('ALTER TABLE custody_log_new RENAME TO custody_log;');
      db.exec('CREATE INDEX IF NOT EXISTS idx_custody_evidence ON custody_log(evidence_id, seq);');
      db.exec(APPEND_ONLY_TRIGGERS_SQL);
    });
    rebuild();
  } finally {
    db.pragma('foreign_keys = ON');
  }
}

export function initDb(sqlitePath) {
  if (sqlitePath !== ':memory:') {
    const dir = path.dirname(path.resolve(sqlitePath));
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new Database(sqlitePath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');

  // 1. Create base tables if they do not exist yet
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      pass_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('INVESTIGATOR', 'LAWYER', 'LAB', 'COURT')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cases (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN', 'CLOSED_FAILED', 'CLOSED_PASSED')),
      closed_by TEXT,
      closed_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (owner_id) REFERENCES users(id),
      FOREIGN KEY (closed_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS evidence (
      id TEXT PRIMARY KEY,
      case_id TEXT NOT NULL,
      file_name TEXT NOT NULL,
      size INTEGER NOT NULL CHECK(size >= 0 AND size <= 104857600),
      mime TEXT NOT NULL,
      sha256 TEXT NOT NULL CHECK(length(sha256) = 64),
      holder_id TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('ACTIVE', 'PENDING_ACK')),
      review_status TEXT NOT NULL DEFAULT 'NONE' CHECK(review_status IN ('NONE', 'EVIDENCE_FAILED', 'VERIFIED_PASSED')),
      created_at TEXT NOT NULL,
      FOREIGN KEY (case_id) REFERENCES cases(id),
      FOREIGN KEY (holder_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS custody_log (${CUSTODY_LOG_DDL});

    CREATE TABLE IF NOT EXISTS user_cleared_cases (
      user_id TEXT NOT NULL,
      case_id TEXT NOT NULL,
      cleared_at TEXT NOT NULL,
      PRIMARY KEY (user_id, case_id),
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (case_id) REFERENCES cases(id)
    );
  `);

  // 2. Run column migrations BEFORE creating indexes
  if (!columnExists(db, 'cases', 'status')) {
    db.exec(`ALTER TABLE cases ADD COLUMN status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN', 'CLOSED_FAILED', 'CLOSED_PASSED'))`);
  }
  if (!columnExists(db, 'cases', 'closed_by')) {
    db.exec(`ALTER TABLE cases ADD COLUMN closed_by TEXT REFERENCES users(id)`);
  }
  if (!columnExists(db, 'cases', 'closed_at')) {
    db.exec(`ALTER TABLE cases ADD COLUMN closed_at TEXT`);
  }
  if (!columnExists(db, 'evidence', 'review_status')) {
    db.exec(`ALTER TABLE evidence ADD COLUMN review_status TEXT NOT NULL DEFAULT 'NONE' CHECK(review_status IN ('NONE', 'EVIDENCE_FAILED', 'VERIFIED_PASSED'))`);
  }

  // 3. Rebuild custody_log transactionally if created with old CHECK constraint
  migrateCustodyLogIfNeeded(db);

  // 4. Create indexes and ensure append-only triggers exist
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_cases_owner ON cases(owner_id);
    CREATE INDEX IF NOT EXISTS idx_cases_status ON cases(status);
    CREATE INDEX IF NOT EXISTS idx_evidence_case ON evidence(case_id);
    CREATE INDEX IF NOT EXISTS idx_evidence_holder ON evidence(holder_id);
    CREATE INDEX IF NOT EXISTS idx_evidence_sha256 ON evidence(sha256);
    CREATE INDEX IF NOT EXISTS idx_custody_evidence ON custody_log(evidence_id, seq);
    CREATE INDEX IF NOT EXISTS idx_cleared_user ON user_cleared_cases(user_id);

    ${APPEND_ONLY_TRIGGERS_SQL}
  `);

  return db;
}
