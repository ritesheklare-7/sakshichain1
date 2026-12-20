# SakshiChain

> **"Proof that evidence stayed untouched."**

A free, lightweight, mobile-first tamper-evident digital evidence vault built for **DECODEP HackDay 2.0 (Problem FOR01)**.

**Banner:** `Demo only. Use dummy files, never real evidence.`

Files are **never uploaded**. Your browser computes the SHA-256 fingerprint using WebCrypto and sends only the hash, file name, size, and MIME type (max 100 MB). Every handover and review decision is recorded in an append-only, HMAC-signed hash chain backed by SQLite triggers. Anyone can verify a file without logging in.

---

## 4-Role Step-by-Step Workflow

`INVESTIGATOR → LAWYER → LAB → COURT`

- **INVESTIGATOR:** transfers only to any `LAWYER` (**Next step**).
- **LAWYER:** transfers to any `LAB` (**Next step**) or back to the `INVESTIGATOR` the file came from (**Previous step**). Clicking red **Not Correct Evidence** logs `MARK_FAILED` and blocks forwarding to `LAB` so it can only return to `INVESTIGATOR`.
- **LAB:** transfers to any `COURT` (**Next step**) or back to the `LAWYER` it came from (**Previous step**). Clicking red **Not Correct Evidence** logs `MARK_FAILED` and blocks forwarding to `COURT` so it can only return to `LAWYER`.
- **COURT:** has no forward step — can return only to the specific `LAB` it came from (**Previous step**). Can issue the final verdict:
  - **Fail (red):** `Evidence failed - Case closed` — locks transfers, uploads, acknowledgements, and mark-failed for everyone.
  - **Pass (green):** `Passed - Case won` — unlocks **Download Passed Case Report** (PDF) for all involved users with every step, every evidence file (name, size, type, full SHA-256, chain-integrity result), final line `CASE STATUS: PASSED - YOU WIN`, and draft/not-legal-advice disclaimer.
- **Clear Past Cases:** available to all roles; hides only closed (`Failed - Closed` / `Passed - Won`) cases from that user's view while keeping `custody_log` strictly append-only.

---

## Run Locally (Windows 11 / macOS / Linux)

1. Requires **Node.js 20+**.
2. Install and run:
   ```bash
   npm install && npm run dev
   ```
   - Backend API: `http://localhost:3000`
   - Vite dev frontend: `http://localhost:5173` (proxies `/api` to port `3000`)

Existing v1 SQLite databases are **migrated automatically on startup** (column migrations run before index creation, and old `custody_log` CHECK constraints are rebuilt transactionally without breaking hashes, signatures, or append-only triggers).

Production single-service mode:
```bash
npm run build
npm start
```

### Demo Credentials (when `SEED_DEMO=true`)

| Role | Name | Email | Password |
| --- | --- | --- | --- |
| `INVESTIGATOR` | Ritesh Eklare | `investigator@sakshichain.demo` | `DemoPassword!23` |
| `LAWYER` | Meera Nair | `lawyer@sakshichain.demo` | `DemoPassword!23` |
| `LAB` | Arjun Kulkarni | `lab@sakshichain.demo` | `DemoPassword!23` |
| `COURT` | Priya Deshmukh | `court@sakshichain.demo` | `DemoPassword!23` |

---

## Deploy on Render (Free Tier, Under 5 Steps)

1. Push this repo to GitHub.
2. In Render, click **New → Blueprint** and select your repo (reads `render.yaml`).
3. Confirm the auto-generated `JWT_SECRET` and `SERVER_SECRET` environment variables.
4. Click **Apply** to build (`npm ci && npm run build`) and start (`npm start`).
5. Open your Render HTTPS URL — demo accounts and sample data seed automatically.

> Render's free tier may spin down when idle and reset the ephemeral SQLite file on restarts/redeploys.

---

## 90-Second Demo Script (Pass & Fail Paths)

1. **Landing & Login (10s):** Show the tagline, sticky demo banner, and 3-step workflow. Log in as `investigator@sakshichain.demo` / `DemoPassword!23`.
2. **Create Case & Upload (15s):** Create a case, upload a dummy `.txt`/`.pdf` file (SHA-256 computed in browser, never uploaded), and point out the red **CUSTODY GAP** alert on the seeded demo case.
3. **Fail / Return Path (25s):** Transfer to **Next step: Meera Nair (LAWYER)**. Log in as `lawyer@sakshichain.demo`, acknowledge receipt, click red **Not Correct Evidence**, and open **Transfer** to show `LAB` is blocked and only **Previous step: Ritesh Eklare (INVESTIGATOR)** is available. Return it, resubmit as Investigator, advance `LAWYER → LAB → COURT`.
4. **Pass / Win Path & PDF (25s):** Log in as `court@sakshichain.demo`, acknowledge receipt, click green **Mark Case Passed — All Evidence Correct (Win)**. Show **Passed - Case won** visible to all users, then click **Download Passed Case Report** (`CASE STATUS: PASSED - YOU WIN`). Also show **Clear Past Cases** removes only closed/passed cases without touching `custody_log`.
5. **Public Verify & Tamper Demo (15s):** Open **Verify (Public)** without logging in, drop the dummy file → green **Unchanged since upload** with masked names (`R. E.`, `M. N.`). Click **Tamper Demo** → red **No match / file differs**.

---

## Tests & Security Verification

```bash
npm test              # Unit (canonical JSON, hash chain), API workflow, & v1 DB migration tests
npm run test:smoke    # End-to-end smoke flow
npm run test:security # Self-hack security test suite
npm audit --omit=dev  # Production dependency vulnerability check
```

See [SECURITY_REPORT.md](./SECURITY_REPORT.md) for full attack results, fixes, and honest residual risks.
