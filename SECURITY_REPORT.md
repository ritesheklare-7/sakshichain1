# SakshiChain — Security Report

Date: 2026-12-20  
Scope: Local self-hack testing via `scripts/security-test.mjs`, v1-to-v2 database migration test (`tests/migration.test.js`), API workflow tests (`tests/api.test.js`), and `npm audit --omit=dev`.

## Summary

- **Self-hack suite (`scripts/security-test.mjs`):** **18 / 18 PASSED** (re-run after adding workflow role bypass, forged targets, IDOR, and CSRF tests on new endpoints)
- **Production dependency audit (`npm audit --omit=dev`):** **0 vulnerabilities**
- **Unit, migration & API tests (`vitest`):** **18 / 18 PASSED**
- **End-to-end smoke script (`scripts/smoke-test.mjs`):** **PASSED**

---

## Attacks Executed & Results

| # | Attack / Check | Vector | Result | Evidence / Defense |
| --- | --- | --- | --- | --- |
| 1 | HTTPS Enforcement | Plain HTTP request in `NODE_ENV=production` | **PASS** | `301` redirect to `https://...` (skips `/api/health`) |
| 2 | Security Headers | Response header inspection | **PASS** | Strict CSP (`script-src 'self'`, `style-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`), HSTS, `X-Content-Type-Options: nosniff`, `X-Powered-By` disabled |
| 3 | Cookie Flags | Inspect `Set-Cookie` on signup in prod mode | **PASS** | `HttpOnly; Secure; SameSite=Strict` |
| 4 | Stored & Reflected XSS | `<script>alert(1)</script>` in user name | **PASS** | React escapes all rendered text (no `dangerouslySetInnerHTML`); strict CSP blocks inline scripts |
| 5 | SQL Injection | `' OR '1'='1`, `admin'--`, `DROP TABLE`, `UNION SELECT` in login, verify, and URL params | **PASS** | Parameterized `better-sqlite3` queries + strict Zod validation; `users` table untouched |
| 6 | Mass Assignment | `role: "ADMIN"` and extra `id` field on signup | **PASS** | Zod `.strict()` + role enum (`INVESTIGATOR`, `LAWYER`, `LAB`, `COURT`) rejects with `400` |
| 7 | Path Traversal & File Limit | `../../etc/passwd`, `..\\windows\\system32\\cmd.exe`, size `101 MB` | **PASS** | Rejected with `400` by `safeFileNameSchema` and `MAX_FILE_SIZE_BYTES` |
| 8 | IDOR Across Users | Bob reads, transfers, and uploads into Alice's case | **PASS** | `403` on view, `403` on transfer, `403` on case upload |
| 9 | Workflow Role Bypass, Forged Targets, IDOR & CSRF (New Endpoints) | Skipping `LAWYER` straight to `LAB`, non-Court `/court-verdict`, non-holding Court `/court-verdict`, unrelated Bob `/recipients`, `/mark-failed`, `/passed-report`, foreign `Origin` on `/mark-failed`, `/court-verdict`, `/clear-history` | **PASS** | All rejected with `403` |
| 10 | Auth Bypass, JWT Tampering & `alg: none` | Missing cookie, `alg:none`, wrong secret, tampered payload | **PASS** | All rejected with `401` (`jwt.verify` pinned to `HS256`, issuer & audience checked) |
| 11 | CSRF (Foreign & Null Origin) | `POST /api/cases` with `Origin: https://evil.example` and `Origin: null` | **PASS** | Rejected with `403` by Origin/Referer check + `SameSite=Strict` cookie |
| 12 | Oversized & Malformed JSON | `40 KB` JSON payload and invalid JSON syntax | **PASS** | `413` on oversized (`32kb` cap), `400` on malformed JSON |
| 13 | Custody Log Immutability | `PUT`/`DELETE` via API + direct SQL `UPDATE`/`DELETE` | **PASS** | API returns `405`; SQLite `BEFORE UPDATE` and `BEFORE DELETE` triggers `RAISE(ABORT, ...)` |
| 14 | Public Verify Info Leakage | `POST /api/verify`, `GET /api/verify/:id`, mismatch `POST /api/verify/:id` | **PASS** | Masked initials only (`R. E.`); no email, user ID, `pass_hash`, or expected SHA-256 on mismatch |
| 15 | DB Row Tampering Detection | Drop trigger on isolated temp DB, mutate `ts` on entry #1, re-enable trigger | **PASS** | Both authenticated details and public verify report `intact: false`, `brokenAtSeq: 1` |
| 16 | Brute-Force Rate Limit | Repeated failed logins against `/api/auth/login` | **PASS** | Strict auth limiter returns `429 Too Many Requests` |
| 17 | Static Path Traversal & Dotfiles | `/%2e%2e/package.json`, `/.env` | **PASS** | `dotfiles: 'deny'`; neither file contents exposed |
| 18 | User Enumeration | Login with unknown email vs wrong password on existing email | **PASS** | Identical error message and timing-shield dummy bcrypt compare |

---

## Fixes Applied

1. **Database migration ordering & `custody_log` rebuild (`server/db.js`)**
   - Column migrations (`cases.status`, `cases.closed_by`, `cases.closed_at`, `evidence.review_status`) now run strictly before index creation.
   - Older `custody_log` tables whose `CHECK` constraint lacks `MARK_FAILED`, `CASE_CLOSED_FAILED`, or `CASE_CLOSED_PASSED` are rebuilt inside a single transaction, copying all rows unchanged and recreating both append-only triggers. Verified by `tests/migration.test.js` and production boot test against an old v1 DB.
2. **Transfer authorization ordering (`server/routes/evidence.js`)**
   - Evidence lookup and holder ownership check (`403`) execute before self-transfer validation (`400`) and role-direction enforcement (`403`).
3. **Production dependency upgrades**
   - `react-router-dom` (v7) and `zod` (v4) resolved prior advisories; `npm audit --omit=dev` reports **0 vulnerabilities**.

---

## Honest Residual Risks

1. **Compromised host with `SERVER_SECRET` + DB write access:** A privileged attacker holding both the database file and `SERVER_SECRET` could drop triggers, alter rows, and recompute valid HMAC signatures. Mitigate in production by anchoring chain-head digests externally.
2. **In-memory rate limiting:** `express-rate-limit` stores counters in process memory; multi-instance deployments need a shared store (e.g. Redis).
3. **Ephemeral free-tier storage:** Render free tier may reset the SQLite file on sleep/redeploy. Use a persistent disk or managed database for real deployments.
4. **File hash vs content truth:** SHA-256 proves bytes did not change after upload; it does not prove the original file content is true or authentic prior to upload.
5. **Dev secret fallback:** Local non-production runs derive deterministic dev secrets when `.env` is unset; production strictly refuses to start without distinct 32+ char `JWT_SECRET` and `SERVER_SECRET`.
6. **Client-side hashing trust:** A compromised user device or browser extension could submit a spoofed hash instead of hashing the real file.
