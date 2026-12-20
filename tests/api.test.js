import { describe, expect, it, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config.js';
import { sha256Hex } from '../server/crypto.js';

function makeApp(extra = {}) {
  const config = loadConfig({
    nodeEnv: 'test',
    sqlitePath: ':memory:',
    seedDemo: false,
    ackTimeoutMin: 2,
    ...extra,
  });
  return { ...createApp(config), config };
}

describe('SakshiChain API integration', () => {
  let app;
  let db;

  beforeEach(() => {
    const built = makeApp();
    app = built.app;
    db = built.db;
  });

  it('handles full flow: signup -> create case -> upload -> transfer -> ack -> verify -> tamper detect', async () => {
    const inv = request.agent(app);
    const law = request.agent(app);

    const invSignup = await inv.post('/api/auth/signup').send({
      name: 'Ritesh Eklare',
      email: 'ritesh@example.com',
      password: 'StrongPassword!1',
      role: 'INVESTIGATOR',
    });
    expect(invSignup.status).toBe(201);
    expect(invSignup.body.user.pass_hash).toBeUndefined();

    const lawSignup = await law.post('/api/auth/signup').send({
      name: 'Meera Nair',
      email: 'meera@example.com',
      password: 'StrongPassword!2',
      role: 'LAWYER',
    });
    expect(lawSignup.status).toBe(201);

    // Create case
    const caseRes = await inv.post('/api/cases').send({ title: 'Receipt Verification Case' });
    expect(caseRes.status).toBe(201);
    const caseId = caseRes.body.case.id;

    // Upload evidence (hash only)
    const fileHash = sha256Hex('college-fee-receipt-dummy-pdf-bytes');
    const evRes = await inv.post('/api/evidence').send({
      caseId,
      fileName: 'receipt.pdf',
      size: 12345,
      mime: 'application/pdf',
      sha256: fileHash,
    });
    expect(evRes.status).toBe(201);
    const evId = evRes.body.evidence.id;

    // Transfer to lawyer
    const usersRes = await inv.get('/api/users');
    const lawyerEntry = usersRes.body.users.find((u) => u.role === 'LAWYER');
    expect(lawyerEntry).toBeDefined();
    expect(lawyerEntry.email).toBeUndefined();

    const txRes = await inv.post(`/api/evidence/${evId}/transfer`).send({ toUserId: lawyerEntry.id });
    expect(txRes.status).toBe(200);
    expect(txRes.body.status).toBe('PENDING_ACK');

    // Sender cannot acknowledge own transfer
    const badAck = await inv.post(`/api/evidence/${evId}/ack`).send({});
    expect(badAck.status).toBe(403);

    // Sender's pending list is empty; lawyer's has 1
    const invPending = await inv.get('/api/evidence/pending');
    expect(invPending.body.pending).toHaveLength(0);
    const lawPending = await law.get('/api/evidence/pending');
    expect(lawPending.body.pending).toHaveLength(1);

    // Lawyer acknowledges
    const ackRes = await law.post(`/api/evidence/${evId}/ack`).send({});
    expect(ackRes.status).toBe(200);
    expect(ackRes.body.status).toBe('ACTIVE');

    // Public verify (no login) matches with masked names and NO email
    const verifyOk = await request(app).post('/api/verify').send({ sha256: fileHash });
    expect(verifyOk.status).toBe(200);
    expect(verifyOk.body.match).toBe(true);
    expect(verifyOk.body.caseTitle).toBe('Receipt Verification Case');
    expect(verifyOk.body.holderMasked).toBe('M. N.');
    expect(verifyOk.body.chain.intact).toBe(true);
    expect(verifyOk.body.timeline).toHaveLength(3);
    const raw = JSON.stringify(verifyOk.body);
    expect(raw).not.toContain('meera@example.com');
    expect(raw).not.toContain('ritesh@example.com');
    expect(raw).not.toContain(lawyerEntry.id);

    // Public verify with tampered 1-byte hash fails
    const tamperedHash = sha256Hex('college-fee-receipt-dummy-pdf-byteS');
    const verifyFail = await request(app).post(`/api/verify/${evId}`).send({ sha256: tamperedHash });
    expect(verifyFail.status).toBe(200);
    expect(verifyFail.body.match).toBe(false);
    expect(JSON.stringify(verifyFail.body)).not.toContain(fileHash);
  });

  it('enforces append-only SQLite triggers on custody_log', async () => {
    const inv = request.agent(app);
    await inv.post('/api/auth/signup').send({
      name: 'Test User',
      email: 't@example.com',
      password: 'Password!123',
      role: 'INVESTIGATOR',
    });
    const c = await inv.post('/api/cases').send({ title: 'Immutable Log Case' });
    await inv.post('/api/evidence').send({
      caseId: c.body.case.id,
      fileName: 'doc.txt',
      size: 100,
      mime: 'text/plain',
      sha256: sha256Hex('doc'),
    });

    expect(() => db.prepare("UPDATE custody_log SET action = 'ACK'").run()).toThrow(/append-only/i);
    expect(() => db.prepare('DELETE FROM custody_log').run()).toThrow(/append-only/i);
  });

  it('blocks IDOR access across unrelated users', async () => {
    const alice = request.agent(app);
    const bob = request.agent(app);

    await alice.post('/api/auth/signup').send({
      name: 'Alice One',
      email: 'alice@example.com',
      password: 'Password!123',
      role: 'INVESTIGATOR',
    });
    await bob.post('/api/auth/signup').send({
      name: 'Bob Two',
      email: 'bob@example.com',
      password: 'Password!123',
      role: 'COURT',
    });

    const c = await alice.post('/api/cases').send({ title: 'Alice Private Case' });
    const ev = await alice.post('/api/evidence').send({
      caseId: c.body.case.id,
      fileName: 'secret.txt',
      size: 50,
      mime: 'text/plain',
      sha256: sha256Hex('secret'),
    });

    expect((await bob.get(`/api/evidence/${ev.body.evidence.id}`)).status).toBe(403);
    expect((await bob.post(`/api/evidence/${ev.body.evidence.id}/transfer`).send({ toUserId: c.body.case.ownerId })).status).toBe(403);
    expect((await bob.post('/api/evidence').send({
      caseId: c.body.case.id,
      fileName: 'inject.txt',
      size: 10,
      mime: 'text/plain',
      sha256: sha256Hex('inject'),
    })).status).toBe(403);
  });

  it('rejects admin role and mass-assignment fields on signup', async () => {
    const resAdmin = await request(app).post('/api/auth/signup').send({
      name: 'Mallory',
      email: 'mallory@example.com',
      password: 'Password!123',
      role: 'ADMIN',
    });
    expect(resAdmin.status).toBe(400);

    const resExtra = await request(app).post('/api/auth/signup').send({
      name: 'Mallory',
      email: 'mallory@example.com',
      password: 'Password!123',
      role: 'INVESTIGATOR',
      id: '00000000-0000-4000-8000-000000000001',
    });
    expect(resExtra.status).toBe(400);
  });

  it('seeds demo users and custody gap when SEED_DEMO=true', async () => {
    const seeded = makeApp({ seedDemo: true });
    const login = await request(seeded.app).post('/api/auth/login').send({
      email: 'investigator@sakshichain.demo',
      password: 'DemoPassword!23',
    });
    expect(login.status).toBe(200);
    const dash = await request(seeded.app)
      .get('/api/evidence/dashboard')
      .set('Cookie', login.headers['set-cookie']);
    expect(dash.status).toBe(200);
    expect(dash.body.stats.custodyGapCount).toBeGreaterThanOrEqual(1);
    expect(dash.body.alerts.some((a) => a.type === 'CUSTODY_GAP')).toBe(true);
  });

  it('refuses to start in production without secrets', () => {
    expect(() =>
      loadConfig({ nodeEnv: 'production', jwtSecret: '', serverSecret: '' })
    ).toThrow(/JWT_SECRET/);
    expect(() =>
      loadConfig({
        nodeEnv: 'production',
        jwtSecret: 'a'.repeat(32),
        serverSecret: 'a'.repeat(32),
      })
    ).toThrow(/distinct/);
  });

  it('enforces strict role workflow, mark-failed return blocking, court verdict, passed report, and clear-history', async () => {
    const inv = request.agent(app);
    const law = request.agent(app);
    const lab1 = request.agent(app);
    const lab2 = request.agent(app);
    const court = request.agent(app);

    const invU = (await inv.post('/api/auth/signup').send({ name: 'Inv One', email: 'inv1@test.com', password: 'Password!1', role: 'INVESTIGATOR' })).body.user;
    const lawU = (await law.post('/api/auth/signup').send({ name: 'Law One', email: 'law1@test.com', password: 'Password!1', role: 'LAWYER' })).body.user;
    const lab1U = (await lab1.post('/api/auth/signup').send({ name: 'Lab One', email: 'lab1@test.com', password: 'Password!1', role: 'LAB' })).body.user;
    const lab2U = (await lab2.post('/api/auth/signup').send({ name: 'Lab Two', email: 'lab2@test.com', password: 'Password!1', role: 'LAB' })).body.user;
    const courtU = (await court.post('/api/auth/signup').send({ name: 'Court One', email: 'court1@test.com', password: 'Password!1', role: 'COURT' })).body.user;

    // Create case + upload evidence
    const openCase = (await inv.post('/api/cases').send({ title: 'Open Ongoing Case' })).body.case;
    const c = (await inv.post('/api/cases').send({ title: 'Workflow Full Case' })).body.case;
    const evHash = sha256Hex('workflow-dummy-file');
    const evId = (await inv.post('/api/evidence').send({
      caseId: c.id, fileName: 'wf.pdf', size: 1024, mime: 'application/pdf', sha256: evHash,
    })).body.evidence.id;

    // 1. INVESTIGATOR sees ONLY LAWYER and CANNOT skip to LAB or COURT
    const invRec = await inv.get(`/api/evidence/${evId}/recipients`);
    expect(invRec.body.recipients.map((r) => r.role)).toEqual(['LAWYER']);
    expect((await inv.post(`/api/evidence/${evId}/transfer`).send({ toUserId: lab1U.id })).status).toBe(403);
    expect((await inv.post(`/api/evidence/${evId}/transfer`).send({ toUserId: courtU.id })).status).toBe(403);

    // Transfer INV -> LAW & ACK
    expect((await inv.post(`/api/evidence/${evId}/transfer`).send({ toUserId: lawU.id })).status).toBe(200);
    expect((await law.post(`/api/evidence/${evId}/ack`).send({})).status).toBe(200);

    // 2. LAWYER marks evidence FAILED -> blocked from forwarding to LAB, can return to INV
    expect((await law.post(`/api/evidence/${evId}/mark-failed`).send({})).status).toBe(200);
    const lawRecFail = await law.get(`/api/evidence/${evId}/recipients`);
    expect(lawRecFail.body.nextAllowed).toBe(false);
    expect(lawRecFail.body.recipients.every((r) => r.role === 'INVESTIGATOR')).toBe(true);
    expect((await law.post(`/api/evidence/${evId}/transfer`).send({ toUserId: lab1U.id })).status).toBe(403);
    expect((await law.post(`/api/evidence/${evId}/transfer`).send({ toUserId: invU.id })).status).toBe(200);
    expect((await inv.post(`/api/evidence/${evId}/ack`).send({})).status).toBe(200);

    // 3. INV resubmits to LAW (review_status resets; MARK_FAILED stays permanently in custody_log)
    expect((await inv.post(`/api/evidence/${evId}/transfer`).send({ toUserId: lawU.id })).status).toBe(200);
    expect((await law.post(`/api/evidence/${evId}/ack`).send({})).status).toBe(200);

    // LAW forwards to LAB1
    expect((await law.post(`/api/evidence/${evId}/transfer`).send({ toUserId: lab1U.id })).status).toBe(200);
    expect((await lab1.post(`/api/evidence/${evId}/ack`).send({})).status).toBe(200);

    // 4. LAB1 marks FAILED -> blocked from COURT, can return to LAW
    expect((await lab1.post(`/api/evidence/${evId}/mark-failed`).send({})).status).toBe(200);
    expect((await lab1.post(`/api/evidence/${evId}/transfer`).send({ toUserId: courtU.id })).status).toBe(403);
    expect((await lab1.post(`/api/evidence/${evId}/transfer`).send({ toUserId: lawU.id })).status).toBe(200);
    expect((await law.post(`/api/evidence/${evId}/ack`).send({})).status).toBe(200);
    expect((await law.post(`/api/evidence/${evId}/transfer`).send({ toUserId: invU.id })).status).toBe(200);
    expect((await inv.post(`/api/evidence/${evId}/ack`).send({})).status).toBe(200);
    expect((await inv.post(`/api/evidence/${evId}/transfer`).send({ toUserId: lawU.id })).status).toBe(200);
    expect((await law.post(`/api/evidence/${evId}/ack`).send({})).status).toBe(200);
    expect((await law.post(`/api/evidence/${evId}/transfer`).send({ toUserId: lab1U.id })).status).toBe(200);
    expect((await lab1.post(`/api/evidence/${evId}/ack`).send({})).status).toBe(200);

    // 5. LAB1 forwards to COURT
    expect((await lab1.post(`/api/evidence/${evId}/transfer`).send({ toUserId: courtU.id })).status).toBe(200);
    expect((await court.post(`/api/evidence/${evId}/ack`).send({})).status).toBe(200);

    // 6. COURT sees ONLY predecessor LAB1 (NOT LAB2, NOT LAW, NOT INV)
    const courtRec = await court.get(`/api/evidence/${evId}/recipients`);
    expect(courtRec.body.recipients.map((r) => r.id)).toEqual([lab1U.id]);
    expect((await court.post(`/api/evidence/${evId}/transfer`).send({ toUserId: lab2U.id })).status).toBe(403);

    // Passed report is NOT available before verdict
    expect((await inv.get(`/api/cases/${c.id}/passed-report`)).status).toBe(409);

    // 7. COURT marks case PASSED (Win)
    const verdict = await court.post(`/api/evidence/${evId}/court-verdict`).send({ verdict: 'PASSED' });
    expect(verdict.status).toBe(200);
    expect(verdict.body.caseStatus).toBe('CLOSED_PASSED');

    // All participants see CLOSED_PASSED and can download passed report
    const reportRes = await inv.get(`/api/cases/${c.id}/passed-report`);
    expect(reportRes.status).toBe(200);
    expect(reportRes.body.report.status).toBe('CLOSED_PASSED');
    expect(reportRes.body.report.evidence[0].sha256).toBe(evHash);
    expect(reportRes.body.report.steps.some((s) => s.action === 'MARK_FAILED')).toBe(true);
    expect(reportRes.body.report.steps.some((s) => s.action === 'CASE_CLOSED_PASSED')).toBe(true);

    // Cannot transfer closed case
    expect((await court.post(`/api/evidence/${evId}/transfer`).send({ toUserId: lab1U.id })).status).toBe(409);
    // Cannot upload, mark-failed, or ack on closed case
    expect((await inv.post('/api/evidence').send({
      caseId: c.id, fileName: 'after.pdf', size: 10, mime: 'application/pdf', sha256: sha256Hex('after'),
    })).status).toBe(409);
    expect((await law.post(`/api/evidence/${evId}/mark-failed`).send({})).status).toBe(403);
    expect((await court.post(`/api/evidence/${evId}/ack`).send({})).status).toBe(409);

    // Unrelated user gets 403 on passed-report (no IDOR)
    const stranger = request.agent(app);
    await stranger.post('/api/auth/signup').send({ name: 'Stranger X', email: 'stranger@test.com', password: 'Password!1', role: 'COURT' });
    expect((await stranger.get(`/api/cases/${c.id}/passed-report`)).status).toBe(403);

    // 8. Clear past cases history clears ONLY closed/passed cases for THAT user, keeps OPEN case, keeps other user's view & custody_log intact
    const logsBefore = db.prepare('SELECT COUNT(*) as c FROM custody_log').get().c;
    const clearRes = await inv.post('/api/cases/clear-history').send({});
    expect(clearRes.status).toBe(200);
    expect(clearRes.body.clearedCount).toBe(1);
    const invCasesAfter = await inv.get('/api/cases');
    expect(invCasesAfter.body.cases.map((x) => x.id)).toEqual([openCase.id]);
    const lawCasesAfter = await law.get('/api/cases');
    expect(lawCasesAfter.body.cases.some((x) => x.id === c.id)).toBe(true);
    const logsAfter = db.prepare('SELECT COUNT(*) as c FROM custody_log').get().c;
    expect(logsAfter).toBe(logsBefore);

    // 9. Also verify verdict permissions (non-Court and non-holding Court get 403) + COURT FAILED verdict locks case
    const c2 = (await inv.post('/api/cases').send({ title: 'Failed Court Case' })).body.case;
    const ev2Id = (await inv.post('/api/evidence').send({
      caseId: c2.id, fileName: 'bad.pdf', size: 100, mime: 'application/pdf', sha256: sha256Hex('bad'),
    })).body.evidence.id;
    await inv.post(`/api/evidence/${ev2Id}/transfer`).send({ toUserId: lawU.id });
    await law.post(`/api/evidence/${ev2Id}/ack`).send({});
    expect((await law.post(`/api/evidence/${ev2Id}/court-verdict`).send({ verdict: 'PASSED' })).status).toBe(403);
    await law.post(`/api/evidence/${ev2Id}/transfer`).send({ toUserId: lab1U.id });
    await lab1.post(`/api/evidence/${ev2Id}/ack`).send({});
    expect((await lab1.post(`/api/evidence/${ev2Id}/court-verdict`).send({ verdict: 'FAILED' })).status).toBe(403);
    await lab1.post(`/api/evidence/${ev2Id}/transfer`).send({ toUserId: courtU.id });
    await court.post(`/api/evidence/${ev2Id}/ack`).send({});
    // Different COURT user not holding the evidence cannot issue verdict
    expect((await stranger.post(`/api/evidence/${ev2Id}/court-verdict`).send({ verdict: 'PASSED' })).status).toBe(403);
    const failVerdict = await court.post(`/api/evidence/${ev2Id}/court-verdict`).send({ verdict: 'FAILED' });
    expect(failVerdict.status).toBe(200);
    expect(failVerdict.body.caseStatus).toBe('CLOSED_FAILED');
    expect((await inv.get(`/api/cases/${c2.id}/passed-report`)).status).toBe(409);
    expect((await court.post(`/api/evidence/${ev2Id}/transfer`).send({ toUserId: lab1U.id })).status).toBe(409);
    expect((await inv.post('/api/evidence').send({
      caseId: c2.id, fileName: 'bad2.pdf', size: 10, mime: 'application/pdf', sha256: sha256Hex('bad2'),
    })).status).toBe(409);
  });
});
