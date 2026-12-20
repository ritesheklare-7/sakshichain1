import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../server/config.js';
import { createApp } from '../server/app.js';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sakshi-smoke-'));
const dbPath = path.join(tmpDir, 'smoke.db');

const config = loadConfig({
  nodeEnv: 'development',
  sqlitePath: dbPath,
  seedDemo: false,
  ackTimeoutMin: 2,
  port: 0,
});

const { app, db } = createApp(config);
const server = app.listen(0);
await new Promise((resolve) => server.once('listening', resolve));
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

class Client {
  constructor() {
    this.cookie = '';
  }
  async req(method, urlPath, body) {
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(this.cookie ? { Cookie: this.cookie } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) {
      this.cookie = setCookie.split(';')[0];
    }
    const data = await res.json().catch(() => null);
    return { status: res.status, data, headers: res.headers };
  }
}

try {
  const inv = new Client();
  const law = new Client();
  const anon = new Client();

  // 1. Signup
  let r = await inv.req('POST', '/api/auth/signup', {
    name: 'Smoke Investigator',
    email: 'smoke.inv@example.com',
    password: 'SmokePassword!123',
    role: 'INVESTIGATOR',
  });
  assert.equal(r.status, 201, 'Investigator signup should succeed');

  r = await law.req('POST', '/api/auth/signup', {
    name: 'Smoke Lawyer',
    email: 'smoke.law@example.com',
    password: 'SmokePassword!123',
    role: 'LAWYER',
  });
  assert.equal(r.status, 201, 'Lawyer signup should succeed');
  const lawId = r.data.user.id;

  // 2. Create case
  r = await inv.req('POST', '/api/cases', { title: 'Smoke Test Dispute' });
  assert.equal(r.status, 201, 'Case creation should succeed');
  const caseId = r.data.case.id;

  // 3. Upload evidence (hash only)
  const payload = Buffer.from('SakshiChain end-to-end smoke dummy file');
  const goodHash = crypto.createHash('sha256').update(payload).digest('hex');
  r = await inv.req('POST', '/api/evidence', {
    caseId,
    fileName: 'smoke_dummy.txt',
    size: payload.length,
    mime: 'text/plain',
    sha256: goodHash,
  });
  assert.equal(r.status, 201, 'Evidence upload should succeed');
  const evId = r.data.evidence.id;

  // 4. Transfer
  r = await inv.req('POST', `/api/evidence/${evId}/transfer`, { toUserId: lawId });
  assert.equal(r.status, 200, 'Transfer should succeed');
  assert.equal(r.data.status, 'PENDING_ACK');

  // 5. Acknowledge
  r = await law.req('POST', `/api/evidence/${evId}/ack`, {});
  assert.equal(r.status, 200, 'ACK should succeed');
  assert.equal(r.data.status, 'ACTIVE');

  // 6. Verify (public, no login)
  r = await anon.req('POST', '/api/verify', { sha256: goodHash });
  assert.equal(r.status, 200);
  assert.equal(r.data.match, true, 'Original hash should match');
  assert.equal(r.data.chain.intact, true, 'Chain should be intact');
  assert.equal(r.data.timeline.length, 3, 'Timeline should have UPLOAD, TRANSFER, ACK');
  assert.equal(r.data.holderMasked, 'S. L.', 'Holder name should be masked');

  // 7. Tamper detect (flip 1 byte)
  const tampered = Buffer.from(payload);
  tampered[0] ^= 0x01;
  const tamperedHash = crypto.createHash('sha256').update(tampered).digest('hex');
  r = await anon.req('POST', `/api/verify/${evId}`, { sha256: tamperedHash });
  assert.equal(r.status, 200);
  assert.equal(r.data.match, false, 'Tampered hash must fail verification');

  console.log('SMOKE TEST PASSED: signup -> case -> upload -> transfer -> ack -> verify -> tamper detect');
} finally {
  server.close();
  db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
