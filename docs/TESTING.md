# PulseWatch Testing & Verification

PulseWatch uses targeted Node verification scripts under `server/scripts/` (built on Node's built-in `assert`, `http`, and Mongoose) plus the Vite production build check. No separate test runner dependency (such as Jest or Vitest) is installed.

> **Important note on this documentation pass:** None of the scripts below were re-run while writing documentation. The results recorded here are the actual outputs from the preceding implementation phases.

---

## Test Scripts Overview

| Command | DB Required | External Internet | Test Type |
|---|---|---|---|
| `node server/scripts/verify-models.js` | No | No | Offline Mongoose schema & `db.js` unit checks |
| `node server/scripts/verify-api.js` | Yes (`server/.env`) | No | Live MongoDB Atlas REST API integration tests |
| `node server/scripts/verify-monitoring.js` | Yes (`server/.env`) | No (mocked HTTP/DNS) | Unit tests (state machine, mocked HTTP/DNS, SSRF) + live DB/scheduler integration tests |
| `node server/scripts/verify-features.js` | Yes (`server/.env`) | Yes (`https://example.com`) | Live Atlas 24h uptime aggregation + live manual `check-now` tests |
| `npm.cmd run build --workspace=client` | No | No | Vite/React production bundle compilation check |

---

## 1. Offline Model Verification — `server/scripts/verify-models.js`
**Scope:** Does not connect to MongoDB or the internet.
- Verifies `server/src/config/db.js` does not auto-connect on import and throws a clear error when `MONGODB_URI` is missing.
- Verifies valid defaults and custom values on `Monitor`, `Check` (including `null` and every allowed error enum), and `Incident` via async `await doc.validate()`.
- Verifies missing required fields, non-HTTP URLs, invalid enums, and out-of-range numbers fail validation.
- Verifies schema `timestamps` options and declared indexes:
  - `Monitor`: `{ isActive: 1, nextCheckAt: 1, lockedUntil: 1 }`
  - `Check`: `{ monitorId: 1, checkedAt: -1 }` and 30-day TTL `{ checkedAt: 1 }` (`expireAfterSeconds: 2592000`)
  - `Incident`: `{ monitorId: 1 }` (`unique: true`, `partialFilterExpression: { status: 'open' }`)

**Historical Result (Phase 2):** Exit code `0`, 11/11 checks passed, 0 warnings.

---

## 2. Live REST API Integration — `server/scripts/verify-api.js`
**Scope:** Connects to MongoDB Atlas via `server/.env`, starts Express on an ephemeral port (`0`), creates a temporary test monitor, runs HTTP requests, and cleans up all test records in `finally`. Does **not** make outbound probes to monitored endpoints.
- `POST /api/monitors` valid creation (`201`).
- `POST /api/monitors` rejects invalid protocol, `localhost`, loopback, private IP, malformed URLs (`400`), invalid config values, and unsupported fields (`400`).
- `GET /api/monitors` and `GET /api/monitors/:id` (`200`), missing monitor (`404`), invalid ObjectId (`400`).
- `PATCH /api/monitors/:id` valid partial update (`200`) and rejects unsupported fields (`400`).
- `GET /api/monitors/:id/checks` returns `[]` for empty history (`200`), `404` for missing monitor, and returns inserted check records.
- `GET /api/incidents` with no filter, `?status=open`, `?status=resolved`, populated monitor info, and invalid status rejection (`400`).
- `GET /api/dashboard/stats` reflects the created monitor and open incident relative to baseline counts.
- `DELETE /api/monitors/:id` removes the monitor and cascades to attached `Check` and `Incident` documents.

**Historical Result (Phase 3, re-run after Phase 4 & feature additions):** Exit code `0`, 11/11 checks passed, 0 warnings.

---

## 3. Monitoring Engine Verification — `server/scripts/verify-monitoring.js`
**Scope:** Split into two sections:
- **Unit tests (mocked HTTP/DNS, no external internet):**
  - Successful `HEAD` check, latency calculation, `agent: false`, TLS `servername`, and IP pinning in custom `lookup`.
  - Unexpected HTTP status including `302` redirect treated as `status_mismatch` (no automatic redirect following).
  - Timeout (`ETIMEDOUT` via timer), connection failure (`ECONNREFUSED`), and DNS lookup failure classification.
  - Non-public IPv4/IPv6 blocking (`127.0.0.1`, `10.0.0.5`, `172.16.0.1`, `192.168.1.1`, `169.254.169.254`, `100.64.0.1`, `224.0.0.1`, `0.0.0.0`, `::1`, `fe80::1`, `fc00::1`, `fd12:3456::1`, `ff02::1`, `::ffff:127.0.0.1`, `::ffff:7f00:0001`), `localhost` blocking, and mixed-DNS rejection (`93.184.216.34` + `169.254.169.254`).
  - Pure `evaluateTransition()` state machine with `failureThreshold: 3` and `recoveryThreshold: 2`.
- **Live MongoDB Atlas integration tests (injected check function, no external internet):**
  - Persists `Check` documents and creates a single open `Incident` on transition to `down`.
  - Confirms MongoDB's partial unique index rejects duplicate open incidents (`code === 11000`).
  - Resolves open incident on recovery with accurate `resolvedAt` and `durationMs`.
  - Confirms `createScheduler()` processes due active monitors, skips inactive monitors, and shuts down cleanly (`isRunning() === false`).
  - Cleans up all temporary test records in `finally`.

**Historical Result (Phase 4 & feature regression):** Exit code `0`, 9/9 checks passed, 0 warnings.

---

## 4. Uptime & Manual Check Feature Tests — `server/scripts/verify-features.js`
**Scope:** Connects to MongoDB Atlas and starts Express on an ephemeral port (`0`), combining synthetic MongoDB check documents for uptime math with **real outbound HTTPS checks against `https://example.com`** for manual checks. Cleans up all test records in `finally`.
- **24-hour uptime (`GET /api/monitors/:id/uptime`):**
  - No checks → `uptimePercentage: null`, `totalChecks: 0`, `period: '24h'`.
  - All successful checks → `100`.
  - 60 checks in the last 24h (proving aggregation is not capped at the latest 50 rows) → `59/60 = 98.3%`, with 3 failed checks older than 24h excluded.
  - Invalid ObjectId → `400`; nonexistent monitor → `404`.
- **Manual check (`POST /api/monitors/:id/check-now`):**
  - Inactive monitor → `409`.
  - Real `https://example.com` probe succeeds (`200`, `check.ok: true`, `statusCode: 200`, numeric `latencyMs`), updates `state: 'up'`, releases lock.
  - Temporarily setting `expectedStatus: 201` causes real `https://example.com` probes to fail as `status_mismatch` while returning HTTP `200`, honoring `failureThreshold: 2`, and opening an incident.
  - Restoring `expectedStatus: 200` recovers after `recoveryThreshold: 2` and resolves the incident with `durationMs`.
  - Pre-locked monitor rejects with `409` without duplicating checks.
  - Two simultaneous `Promise.all` manual check calls return exactly `[200, 409]` and insert only 1 check.
  - Stubbing `checkProcessor.processMonitorCheck` to throw returns `500` and confirms `lockedUntil` is released (`null`).
  - Invalid ObjectId → `400`; nonexistent monitor → `404`.

**Historical Result (feature implementation pass):** Exit code `0`, 12/12 checks passed, 0 warnings.

---

## 5. Additional Live End-to-End Checks Performed Earlier
- **Phase 2 live `/health` check (`PORT=5001`):** Returned HTTP `200` with `{"status":"ok","service":"PulseWatch API","database":{"status":"connected","readyState":1}}` and confirmed all 3 collections' indexes exist in MongoDB Atlas.
- **Phase 5 Vite proxy & live scheduler smoke test (`:5173` proxying to `:5001`):** Confirmed SPA fallback (`200 text/html`) on `/`, `/dashboard`, `/monitors`, `/monitors/:id`, `/incidents`, created a real monitor for `https://example.com`, observed the background scheduler persist a real check (`ok: true`, `statusCode: 200`, `latencyMs: 44`), verified `PATCH`, `GET /api/incidents`, `GET /api/dashboard/stats`, and deleted the test monitor.
- **Frontend production build (`npm.cmd run build --workspace=client`):** Exit code `0`, 45 modules transformed in `878ms`.

## Not Yet Verified
- **Interactive browser visual QA:** Automated clicking, modal rendering, mobile drawer behavior, and browser console inspection were blocked in this environment because Chrome remote debugging (`DevToolsActivePort`) was not active.
- **Live external timeout/DNS-failure/redirect probes:** Tested via mocked transports in `verify-monitoring.js`, not against live misbehaving public hosts.
