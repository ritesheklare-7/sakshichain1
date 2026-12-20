import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import Database from 'better-sqlite3';
import { loadConfig } from '../server/config.js';
import { createApp } from '../server/app.js';

const results = [];
function record(name, passed, detail) {
  results.push({ name, passed, detail });
  const mark = passed ? 'PASS' : 'FAIL';
  console.log(`[${mark}] ${name} — ${detail}`);
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sakshi-sec-'));
const dbPath = path.join(tmpDir, 'sec.db');

const prodJwtSecret = crypto.randomBytes(32).toString('hex');
const prodServerSecret = crypto.randomBytes(32).toString('hex');

const config = loadConfig({
  nodeEnv: 'production',
  jwtSecret: prodJwtSecret,
  serverSecret: prodServerSecret,
  sqlitePath: dbPath,
  seedDemo: false,
  ackTimeoutMin: 2,
  appOrigin: 'https://sakshichain.test',
  rateLimits: {
    authMax: 15,
    apiMax: 120,
    verifyMax: 40,
    windowMs: 60 * 1000,
  },
});

const { app, db } = createApp(config);
const server = app.listen(0);
await new Promise((resolve) => server.once('listening', resolve));
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

async function rawReq(method, urlPath, { body, rawBody, headers = {}, cookie = '', https = true } = {}) {
  const reqHeaders = {
    ...(https ? { 'X-Forwarded-Proto': 'https' } : {}),
    ...(cookie ? { Cookie: cookie } : {}),
    ...headers,
  };
  let payload = rawBody;
  if (body !== undefined) {
    reqHeaders['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: reqHeaders,
    body: payload,
    redirect: 'manual',
  });
  const setCookie = res.headers.get('set-cookie') || '';
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, headers: res.headers, setCookie, text, json };
}

try {
  // 1. HTTPS redirect in production
  const httpRes = await rawReq('GET', '/api/auth/me', { https: false });
  record(
    'HTTPS redirect (production)',
    httpRes.status === 301 && (httpRes.headers.get('location') || '').startsWith('https://'),
    `status=${httpRes.status}`
  );

  // 2. Security headers
  const hdrRes = await rawReq('GET', '/api/health');
  const csp = hdrRes.headers.get('content-security-policy') || '';
  const hsts = hdrRes.headers.get('strict-transport-security') || '';
  const xct = hdrRes.headers.get('x-content-type-options') || '';
  const xpb = hdrRes.headers.get('x-powered-by');
  record(
    'Security headers (CSP, HSTS, nosniff, no X-Powered-By)',
    csp.includes("script-src 'self'") &&
      csp.includes("frame-ancestors 'none'") &&
      hsts.includes('max-age=') &&
      xct === 'nosniff' &&
      !xpb,
    `csp_ok=${csp.includes("script-src 'self'")}, hsts=${Boolean(hsts)}, nosniff=${xct}`
  );

  // 3. Signup Alice & Bob + Cookie flag check
  const aliceSignup = await rawReq('POST', '/api/auth/signup', {
    body: {
      name: 'Alice <script>alert(1)</script>',
      email: 'alice.sec@example.com',
      password: 'StrongPassword!1',
      role: 'INVESTIGATOR',
    },
  });
  const aliceCookie = aliceSignup.setCookie.split(';')[0];
  const scLower = aliceSignup.setCookie.toLowerCase();
  record(
    'Cookie flags (HttpOnly, Secure, SameSite=Strict)',
    aliceSignup.status === 201 &&
      scLower.includes('httponly') &&
      scLower.includes('secure') &&
      scLower.includes('samesite=strict'),
    `flags=${aliceSignup.setCookie.split(';').slice(1).join(';').trim()}`
  );

  const bobSignup = await rawReq('POST', '/api/auth/signup', {
    body: {
      name: 'Bob Inspector',
      email: 'bob.sec@example.com',
      password: 'StrongPassword!2',
      role: 'LAWYER',
    },
  });
  const bobCookie = bobSignup.setCookie.split(';')[0];
  const bobId = bobSignup.json.user.id;
  const aliceId = aliceSignup.json.user.id;

  // 4. Stored XSS check (JSON response stores safely, CSP blocks inline script)
  const meRes = await rawReq('GET', '/api/auth/me', { cookie: aliceCookie });
  record(
    'XSS protection (CSP blocks script execution & React escapes text)',
    meRes.status === 200 &&
      (meRes.headers.get('content-security-policy') || '').includes("script-src 'self'") &&
      !(meRes.headers.get('content-security-policy') || '').includes('unsafe-inline'),
    'no unsafe-inline in script-src'
  );

  // 5. SQL injection in login, signup, case creation, verify, params
  const sqliPayloads = [
    "' OR '1'='1",
    "admin'--",
    "1; DROP TABLE users; --",
    "' UNION SELECT id, pass_hash, email, role, created_at FROM users--",
  ];
  let sqliBlocked = true;
  for (const p of sqliPayloads) {
    const r1 = await rawReq('POST', '/api/auth/login', { body: { email: p, password: p } });
    const r2 = await rawReq('POST', '/api/verify', { body: { sha256: p } });
    const r3 = await rawReq('GET', `/api/evidence/${encodeURIComponent(p)}`, { cookie: aliceCookie });
    if (r1.status === 200 || r1.status >= 500 || r2.status >= 500 || r2.json?.match || r3.status === 200 || r3.status >= 500) {
      sqliBlocked = false;
    }
  }
  const userCountAfter = db.prepare('SELECT COUNT(*) as c FROM users').get().c;
  record(
    'SQL injection across fields and params',
    sqliBlocked && userCountAfter === 2,
    `users_intact=${userCountAfter}`
  );

  // 6. Mass assignment (role=ADMIN, id, pass_hash)
  const ma1 = await rawReq('POST', '/api/auth/signup', {
    body: {
      name: 'Mallory Admin',
      email: 'mallory@example.com',
      password: 'Password!123',
      role: 'ADMIN',
    },
  });
  const ma2 = await rawReq('POST', '/api/auth/signup', {
    body: {
      name: 'Mallory Extra',
      email: 'mallory2@example.com',
      password: 'Password!123',
      role: 'COURT',
      id: '00000000-0000-4000-8000-000000000000',
    },
  });
  record(
    'Mass assignment / admin role injection',
    ma1.status === 400 && ma2.status === 400,
    `admin=${ma1.status}, extra_id=${ma2.status}`
  );

  // 7. Create case & upload evidence (also test path traversal + oversize)
  const caseRes = await rawReq('POST', '/api/cases', {
    cookie: aliceCookie,
    body: { title: 'Security Test Case' },
  });
  const caseId = caseRes.json.case.id;

  const pt1 = await rawReq('POST', '/api/evidence', {
    cookie: aliceCookie,
    body: {
      caseId,
      fileName: '../../etc/passwd',
      size: 100,
      mime: 'text/plain',
      sha256: 'a'.repeat(64),
    },
  });
  const pt2 = await rawReq('POST', '/api/evidence', {
    cookie: aliceCookie,
    body: {
      caseId,
      fileName: '..\\windows\\system32\\cmd.exe',
      size: 100,
      mime: 'text/plain',
      sha256: 'a'.repeat(64),
    },
  });
  const oversizeFile = await rawReq('POST', '/api/evidence', {
    cookie: aliceCookie,
    body: {
      caseId,
      fileName: 'huge.bin',
      size: 101 * 1024 * 1024,
      mime: 'application/octet-stream',
      sha256: 'a'.repeat(64),
    },
  });
  record(
    'Path traversal & >100MB file validation',
    pt1.status === 400 && pt2.status === 400 && oversizeFile.status === 400,
    `pt1=${pt1.status}, pt2=${pt2.status}, huge=${oversizeFile.status}`
  );

  // Valid upload
  const goodHash = crypto.createHash('sha256').update('security-dummy-file').digest('hex');
  const evRes = await rawReq('POST', '/api/evidence', {
    cookie: aliceCookie,
    body: {
      caseId,
      fileName: 'dummy_sec.txt',
      size: 19,
      mime: 'text/plain',
      sha256: goodHash,
    },
  });
  const evId = evRes.json.evidence.id;

  // 8. IDOR checks (Bob cannot view, transfer, ack, or attach to Alice's case)
  const idorView = await rawReq('GET', `/api/evidence/${evId}`, { cookie: bobCookie });
  const idorTx = await rawReq('POST', `/api/evidence/${evId}/transfer`, {
    cookie: bobCookie,
    body: { toUserId: bobId },
  });
  const idorUpload = await rawReq('POST', '/api/evidence', {
    cookie: bobCookie,
    body: {
      caseId,
      fileName: 'evil.txt',
      size: 10,
      mime: 'text/plain',
      sha256: 'b'.repeat(64),
    },
  });
  record(
    'IDOR protection across users',
    idorView.status === 403 && idorTx.status === 403 && idorUpload.status === 403,
    `view=${idorView.status}, transfer=${idorTx.status}, case_upload=${idorUpload.status}`
  );

  // 8b. Workflow role bypass, forged transfer target, IDOR on new endpoints, and CSRF on new mutating routes
  const labSignup = await rawReq('POST', '/api/auth/signup', {
    body: {
      name: 'Charlie Lab',
      email: 'charlie.lab@example.com',
      password: 'StrongPassword!3',
      role: 'LAB',
    },
  });
  const labCookie = labSignup.setCookie.split(';')[0];
  const labId = labSignup.json.user.id;

  const courtSignup = await rawReq('POST', '/api/auth/signup', {
    body: {
      name: 'Judge Diana',
      email: 'diana.court@example.com',
      password: 'StrongPassword!4',
      role: 'COURT',
    },
  });
  const courtCookie = courtSignup.setCookie.split(';')[0];

  // Alice (INVESTIGATOR) tries to skip LAWYER and forge transfer straight to LAB
  const skipRole = await rawReq('POST', `/api/evidence/${evId}/transfer`, {
    cookie: aliceCookie,
    body: { toUserId: labId },
  });
  // Alice (INVESTIGATOR) tries role-restricted /mark-failed and /court-verdict
  const invMarkFail = await rawReq('POST', `/api/evidence/${evId}/mark-failed`, { cookie: aliceCookie, body: {} });
  const invVerdict = await rawReq('POST', `/api/evidence/${evId}/court-verdict`, {
    cookie: aliceCookie,
    body: { verdict: 'PASSED' },
  });
  // Unrelated Bob tries IDOR on /recipients, /mark-failed, /court-verdict, /passed-report
  const idorRec = await rawReq('GET', `/api/evidence/${evId}/recipients`, { cookie: bobCookie });
  const idorMarkFail = await rawReq('POST', `/api/evidence/${evId}/mark-failed`, { cookie: bobCookie, body: {} });
  const idorReport = await rawReq('GET', `/api/cases/${caseId}/passed-report`, { cookie: bobCookie });
  // Court not holding evidence cannot issue verdict
  const nonHoldingVerdict = await rawReq('POST', `/api/evidence/${evId}/court-verdict`, {
    cookie: courtCookie,
    body: { verdict: 'PASSED' },
  });
  // CSRF foreign Origin on new mutating endpoints
  const csrfMarkFail = await rawReq('POST', `/api/evidence/${evId}/mark-failed`, {
    cookie: bobCookie,
    headers: { Origin: 'https://evil.example' },
    body: {},
  });
  const csrfVerdict = await rawReq('POST', `/api/evidence/${evId}/court-verdict`, {
    cookie: courtCookie,
    headers: { Origin: 'https://evil.example' },
    body: { verdict: 'PASSED' },
  });
  const csrfClear = await rawReq('POST', '/api/cases/clear-history', {
    cookie: aliceCookie,
    headers: { Origin: 'https://evil.example' },
    body: {},
  });
  record(
    'Workflow role bypass, forged targets, IDOR & CSRF on new endpoints',
    skipRole.status === 403 &&
      invMarkFail.status === 403 &&
      invVerdict.status === 403 &&
      idorRec.status === 403 &&
      idorMarkFail.status === 403 &&
      idorReport.status === 403 &&
      nonHoldingVerdict.status === 403 &&
      csrfMarkFail.status === 403 &&
      csrfVerdict.status === 403 &&
      csrfClear.status === 403,
    `skip=${skipRole.status}, mark=${invMarkFail.status}/${idorMarkFail.status}, verdict=${invVerdict.status}/${nonHoldingVerdict.status}, rec=${idorRec.status}, report=${idorReport.status}, csrf=${csrfMarkFail.status}/${csrfVerdict.status}/${csrfClear.status}`
  );
  // Keep reference used
  void labCookie;

  // 9. Auth bypass, JWT tampering & alg:none
  const noAuth = await rawReq('GET', '/api/evidence');
  const noneHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const nonePayload = Buffer.from(JSON.stringify({ sub: aliceId, role: 'INVESTIGATOR', iss: 'sakshichain', aud: 'sakshichain-web' })).toString('base64url');
  const algNoneCookie = `${config.cookieName}=${noneHeader}.${nonePayload}.`;
  const algNoneRes = await rawReq('GET', '/api/evidence', { cookie: algNoneCookie });

  const forgedJwt = jwt.sign({ sub: aliceId, role: 'INVESTIGATOR' }, 'wrong-secret', {
    algorithm: 'HS256',
    issuer: 'sakshichain',
    audience: 'sakshichain-web',
  });
  const forgedRes = await rawReq('GET', '/api/evidence', { cookie: `${config.cookieName}=${forgedJwt}` });

  const rawToken = aliceCookie.split('=')[1];
  const parts = rawToken.split('.');
  const tamperedPayload = Buffer.from(JSON.stringify({ sub: bobId, role: 'COURT', iss: 'sakshichain', aud: 'sakshichain-web' })).toString('base64url');
  const tamperedRes = await rawReq('GET', '/api/evidence', {
    cookie: `${config.cookieName}=${parts[0]}.${tamperedPayload}.${parts[2]}`,
  });

  record(
    'Auth bypass, JWT tampering & alg:none',
    noAuth.status === 401 && algNoneRes.status === 401 && forgedRes.status === 401 && tamperedRes.status === 401,
    `noAuth=${noAuth.status}, algNone=${algNoneRes.status}, forged=${forgedRes.status}, tampered=${tamperedRes.status}`
  );

  // 10. CSRF foreign Origin & null Origin
  const csrfForeign = await rawReq('POST', '/api/cases', {
    cookie: aliceCookie,
    headers: { Origin: 'https://evil.example' },
    body: { title: 'CSRF Attack Case' },
  });
  const csrfNull = await rawReq('POST', '/api/cases', {
    cookie: aliceCookie,
    headers: { Origin: 'null' },
    body: { title: 'CSRF Null Origin' },
  });
  record(
    'CSRF foreign Origin & null Origin rejection',
    csrfForeign.status === 403 && csrfNull.status === 403,
    `foreign=${csrfForeign.status}, null=${csrfNull.status}`
  );

  // 11. Oversized & malformed JSON payload
  const bigBody = await rawReq('POST', '/api/cases', {
    cookie: aliceCookie,
    rawBody: JSON.stringify({ title: 'A'.repeat(40000) }),
    headers: { 'Content-Type': 'application/json' },
  });
  const badJson = await rawReq('POST', '/api/cases', {
    cookie: aliceCookie,
    rawBody: '{not-valid-json',
    headers: { 'Content-Type': 'application/json' },
  });
  record(
    'Oversized & malformed JSON payloads',
    bigBody.status === 413 && badJson.status === 400,
    `oversized=${bigBody.status}, malformed=${badJson.status}`
  );

  // 12. Custody log immutability (API + SQLite triggers)
  const apiUpd = await rawReq('PUT', `/api/evidence/${evId}/custody`, { cookie: aliceCookie, body: {} });
  const apiDel = await rawReq('DELETE', `/api/evidence/${evId}/custody/123`, { cookie: aliceCookie });
  const apiGlobalDel = await rawReq('DELETE', '/api/custody/123', { cookie: aliceCookie });
  let sqlUpdBlocked = false;
  let sqlDelBlocked = false;
  try {
    db.prepare("UPDATE custody_log SET action = 'ACK'").run();
  } catch {
    sqlUpdBlocked = true;
  }
  try {
    db.prepare('DELETE FROM custody_log').run();
  } catch {
    sqlDelBlocked = true;
  }
  record(
    'Custody log append-only (API + SQL triggers)',
    apiUpd.status === 405 && apiDel.status === 405 && apiGlobalDel.status === 405 && sqlUpdBlocked && sqlDelBlocked,
    `api=${apiUpd.status}/${apiDel.status}/${apiGlobalDel.status}, sqlUpd=${sqlUpdBlocked}, sqlDel=${sqlDelBlocked}`
  );

  // 13. Public verify info leakage check
  const pubOk = await rawReq('POST', '/api/verify', { body: { sha256: goodHash } });
  const pubRaw = JSON.stringify(pubOk.json || {});
  const pubMeta = await rawReq('GET', `/api/verify/${evId}`);
  const pubMetaRaw = JSON.stringify(pubMeta.json || {});
  const pubFail = await rawReq('POST', `/api/verify/${evId}`, { body: { sha256: 'c'.repeat(64) } });
  const pubFailRaw = JSON.stringify(pubFail.json || {});
  record(
    'Public verify info leakage check',
    pubOk.status === 200 &&
      !pubRaw.includes('alice.sec@example.com') &&
      !pubRaw.includes(aliceId) &&
      !pubRaw.includes('pass_hash') &&
      !pubMetaRaw.includes(goodHash) &&
      !pubFailRaw.includes(goodHash),
    'no email, userId, pass_hash, or expected hash leaked'
  );

  // 14. Tamper DB row directly (simulating privileged attacker dropping trigger) & verify chain detects it
  const rawDb = new Database(dbPath);
  rawDb.exec('DROP TRIGGER custody_log_no_update');
  rawDb.prepare("UPDATE custody_log SET ts = '2020-01-01T00:00:00.000Z' WHERE evidence_id = ? AND seq = 1").run(evId);
  rawDb.exec(`
    CREATE TRIGGER custody_log_no_update
    BEFORE UPDATE ON custody_log
    BEGIN
      SELECT RAISE(ABORT, 'custody_log is append-only: UPDATE is forbidden');
    END;
  `);
  rawDb.close();

  const afterTamper = await rawReq('GET', `/api/evidence/${evId}`, { cookie: aliceCookie });
  const afterTamperPub = await rawReq('POST', '/api/verify', { body: { sha256: goodHash } });
  record(
    'DB row tampering detected by chain recomputation',
    afterTamper.json?.evidence?.chain?.intact === false &&
      afterTamper.json?.evidence?.chain?.brokenAtSeq === 1 &&
      afterTamperPub.json?.chain?.intact === false &&
      afterTamperPub.json?.chain?.brokenAtSeq === 1,
    `brokenAtSeq=${afterTamper.json?.evidence?.chain?.brokenAtSeq}`
  );

  // 15. Brute-force / auth rate-limit check
  let hit429 = false;
  for (let i = 0; i < 20; i += 1) {
    const r = await rawReq('POST', '/api/auth/login', {
      body: { email: 'alice.sec@example.com', password: `wrong-pass-${i}` },
    });
    if (r.status === 429) {
      hit429 = true;
      break;
    }
  }
  record('Brute-force rate limiting on /api/auth/login', hit429, `429_triggered=${hit429}`);

  // 16. Static path traversal check
  const staticPt = await rawReq('GET', '/%2e%2e/package.json');
  const staticDot = await rawReq('GET', '/.env');
  record(
    'Static path traversal & dotfile denial',
    !staticPt.text.includes('"dependencies"') && !staticDot.text.includes('JWT_SECRET'),
    `pt=${staticPt.status}, dot=${staticDot.status}`
  );

  // 17. Generic login error (no email enumeration)
  const genericUnknown = await rawReq('POST', '/api/auth/verify', { body: {} });
  // Note: login rate limiter is now exhausted, verify via direct separate app instance with fresh limiter
  const freshCfg = loadConfig({
    nodeEnv: 'test',
    sqlitePath: ':memory:',
    seedDemo: false,
  });
  const fresh = createApp(freshCfg);
  const s2 = fresh.app.listen(0);
  await new Promise((r) => s2.once('listening', r));
  const p2 = s2.address().port;
  const g1 = await (await fetch(`http://127.0.0.1:${p2}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'doesnotexist@example.com', password: 'WrongPassword1' }),
  })).json();
  await fetch(`http://127.0.0.1:${p2}/api/auth/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Existing User', email: 'exists@example.com', password: 'RealPassword!1', role: 'LAB' }),
  });
  const g2 = await (await fetch(`http://127.0.0.1:${p2}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'exists@example.com', password: 'WrongPassword1' }),
  })).json();
  s2.close();
  fresh.db.close();
  record(
    'Generic login error (no user enumeration)',
    g1.error === g2.error && genericUnknown.status >= 400,
    `msg="${g1.error}"`
  );

  const failed = results.filter((r) => !r.passed);
  console.log(`\nSecurity suite complete: ${results.length - failed.length}/${results.length} passed.`);
  if (failed.length > 0) {
    process.exitCode = 1;
  }
} finally {
  server.close();
  db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
