import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { computeEntryHash, signEntryHash, sha256Hex } from './crypto.js';

export const DEMO_USERS = [
  {
    name: 'Ritesh Eklare',
    email: 'investigator@sakshichain.demo',
    password: 'DemoPassword!23',
    role: 'INVESTIGATOR',
  },
  {
    name: 'Meera Nair',
    email: 'lawyer@sakshichain.demo',
    password: 'DemoPassword!23',
    role: 'LAWYER',
  },
  {
    name: 'Arjun Kulkarni',
    email: 'lab@sakshichain.demo',
    password: 'DemoPassword!23',
    role: 'LAB',
  },
  {
    name: 'Priya Deshmukh',
    email: 'court@sakshichain.demo',
    password: 'DemoPassword!23',
    role: 'COURT',
  },
];

export function seedDemoData(db, config) {
  const existingCount = db.prepare('SELECT COUNT(*) as c FROM users').get().c;
  if (existingCount > 0) {
    return { seeded: false };
  }

  const now = Date.now();
  const minAgo = (m) => new Date(now - m * 60 * 1000).toISOString();

  const insertUser = db.prepare(`
    INSERT INTO users (id, name, email, pass_hash, role, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const insertCase = db.prepare(`
    INSERT INTO cases (id, title, owner_id, created_at)
    VALUES (?, ?, ?, ?)
  `);
  const insertEvidence = db.prepare(`
    INSERT INTO evidence (id, case_id, file_name, size, mime, sha256, holder_id, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertLog = db.prepare(`
    INSERT INTO custody_log (id, evidence_id, seq, action, from_user, to_user, prev_hash, entry_hash, sig, ts)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const createdUsers = {};
  for (const u of DEMO_USERS) {
    const id = crypto.randomUUID();
    const passHash = bcrypt.hashSync(u.password, config.bcryptRounds);
    insertUser.run(id, u.name, u.email, passHash, u.role, minAgo(120));
    createdUsers[u.role] = { ...u, id };
  }

  const inv = createdUsers.INVESTIGATOR;
  const law = createdUsers.LAWYER;
  const lab = createdUsers.LAB;

  const appendEntry = (evidenceId, fileSha256, seq, action, fromUser, toUser, prevHash, ts) => {
    const entryHash = computeEntryHash({
      evidence_id: evidenceId,
      seq,
      action,
      from: fromUser,
      to: toUser,
      file_sha256: fileSha256,
      ts,
      prev_hash: prevHash,
    });
    const sig = signEntryHash(entryHash, config.serverSecret);
    insertLog.run(crypto.randomUUID(), evidenceId, seq, action, fromUser, toUser, prevHash, entryHash, sig, ts);
    return entryHash;
  };

  // Sample Case with both a verified intact evidence item and a custody-gap item
  const caseId = crypto.randomUUID();
  insertCase.run(caseId, 'Demo: College Fee Receipt Dispute', inv.id, minAgo(60));

  // Evidence 1: Verified handover (UPLOAD -> TRANSFER -> ACK)
  const ev1Id = crypto.randomUUID();
  const ev1Hash = sha256Hex('SakshiChain demo receipt file content v1');
  insertEvidence.run(
    ev1Id,
    caseId,
    'College_Fee_Receipt_Demo.pdf',
    245760,
    'application/pdf',
    ev1Hash,
    law.id,
    'ACTIVE',
    minAgo(45)
  );
  const ev1h1 = appendEntry(ev1Id, ev1Hash, 1, 'UPLOAD', inv.id, null, 'GENESIS', minAgo(45));
  const ev1h2 = appendEntry(ev1Id, ev1Hash, 2, 'TRANSFER', inv.id, law.id, ev1h1, minAgo(30));
  appendEntry(ev1Id, ev1Hash, 3, 'ACK', inv.id, law.id, ev1h2, minAgo(28));

  // Evidence 2: Custody gap (UPLOAD -> TRANSFER pending ack for 12 minutes; default seed timeout is 2 min)
  const ev2Id = crypto.randomUUID();
  const ev2Hash = sha256Hex('SakshiChain demo device report content v1');
  insertEvidence.run(
    ev2Id,
    caseId,
    'Device_Report_Demo.txt',
    18432,
    'text/plain',
    ev2Hash,
    inv.id,
    'PENDING_ACK',
    minAgo(20)
  );
  const ev2h1 = appendEntry(ev2Id, ev2Hash, 1, 'UPLOAD', inv.id, null, 'GENESIS', minAgo(20));
  appendEntry(ev2Id, ev2Hash, 2, 'TRANSFER', inv.id, law.id, ev2h1, minAgo(12));

  // Evidence 3: Active in Lab (for richer demo dashboard)
  const ev3Id = crypto.randomUUID();
  const ev3Hash = sha256Hex('SakshiChain demo forensic image metadata v1');
  insertEvidence.run(
    ev3Id,
    caseId,
    'Lab_Metadata_Demo.json',
    4096,
    'application/json',
    ev3Hash,
    lab.id,
    'ACTIVE',
    minAgo(15)
  );
  const ev3h1 = appendEntry(ev3Id, ev3Hash, 1, 'UPLOAD', inv.id, null, 'GENESIS', minAgo(15));
  const ev3h2 = appendEntry(ev3Id, ev3Hash, 2, 'TRANSFER', inv.id, lab.id, ev3h1, minAgo(10));
  appendEntry(ev3Id, ev3Hash, 3, 'ACK', inv.id, lab.id, ev3h2, minAgo(9));

  return { seeded: true, caseId, evidenceIds: [ev1Id, ev2Id, ev3Id] };
}
