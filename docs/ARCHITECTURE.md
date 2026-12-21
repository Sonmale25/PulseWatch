# PulseWatch Architecture

This document describes the runtime architecture, module responsibilities, data flow, and safety mechanisms implemented in PulseWatch.

## High-Level Architecture

PulseWatch is an **npm workspaces monorepo** containing two packages:

- **`client/` (`@pulsewatch/client`)** — ES module React 18 SPA built with Vite 5 and React Router 6.
- **`server/` (`@pulsewatch/server`)** — CommonJS Express 4 REST API, Mongoose 9 data layer, and single-process background monitoring scheduler.

```mermaid
flowchart TB
  subgraph Client["Frontend (client/)"]
    UI["React Pages\nDashboard · Monitors · Detail · Incidents"]
    ApiClient["services/api.js\n(fetch + ApiError)"]
    UI --> ApiClient
  end

  subgraph Server["Backend (server/)"]
    Express["app.js\n(helmet, cors, json, morgan, routes, error handler)"]
    Val["validators/monitorValidator.js\n(URL + field + ObjectId validation)"]
    Ctrls["controllers/\nmonitor · incident · dashboard"]
    Proc["services/checkProcessor.js\n(Check save, state update, incidents)"]
    Safety["utils/urlSafety.js\n(non-public IPv4/IPv6 + DNS check)"]
    Checker["services/httpChecker.js\n(GET/HEAD, pinned IP, timeout, no redirects)"]
    SM["core/stateTransition.js\n(pure threshold state machine)"]
    Sched["worker/scheduler.js\n(5s poll, atomic lock, batch=5)"]
    DbCfg["config/db.js\n(connectDB, disconnectDB, getDatabaseStatus)"]

    Express --> Ctrls
    Ctrls --> Val
    Ctrls -->|"POST /check-now"| Proc
    Sched --> Proc
    Proc --> Checker
    Checker --> Safety
    Proc --> SM
  end

  subgraph External["External Dependencies"]
    Mongo[("MongoDB Atlas\nMonitor · Check · Incident")]
    Targets["Public HTTP/HTTPS\nEndpoints"]
  end

  ApiClient -->|"/api/* & /health\n(Vite proxy in dev)"| Express
  DbCfg --> Mongo
  Ctrls --> Mongo
  Sched --> Mongo
  Proc --> Mongo
  Checker --> Targets
```

## Component Responsibilities

### 1. Frontend (`client/src/`)
- **Vite (`client/vite.config.js`):** Serves the React SPA on port `5173` and proxies `/api` and `/health` to `VITE_API_PROXY_TARGET` (default `http://localhost:5000`).
- **Routing (`App.jsx`):** Uses `BrowserRouter` with routes `/dashboard` (and `/` redirect), `/monitors`, `/monitors/:monitorId`, `/incidents`, and a catch-all 404 view. All routes render inside `SidebarLayout`.
- **API Client (`services/api.js`):** Centralizes `fetch` calls, parses JSON safely, reads optional `VITE_API_BASE_URL`, and throws `ApiError` objects carrying HTTP `status` and backend validation `details`.
- **Pages:**
  - `DashboardPage.jsx`: Displays 5 summary counters from `/api/dashboard/stats`, monitor overview table with real latest latency and 24h uptime (capped at 10 checked monitors per refresh), recent incidents, and 20s auto-refresh.
  - `MonitorsPage.jsx`: Full CRUD table with client-side search/status filtering, `MonitorFormModal`, and `ConfirmDialog`.
  - `MonitorDetailPage.jsx`: Configuration summary, 24h uptime readout, `Run Check Now` button, latest 50 checks table, and monitor-specific incidents (filtered client-side from `/api/incidents`).
  - `IncidentsPage.jsx`: Lists incidents with backend `status` filter (`open` / `resolved`).
- **Formatting (`utils/format.js`):** Formats timestamps, relative times, intervals, latencies, durations, error labels, and uptime percentages (`N/A` when `null`).

### 2. Express Server & Startup (`server/src/`)
- **`server.js`:**
  1. Loads `server/.env` explicitly via `dotenv.config({ path: path.resolve(__dirname, '../.env') })`.
  2. Connects to MongoDB via `connectDB()` **before** calling `app.listen()`. If the URI is missing or unreachable, the process logs the error and exits with code `1`.
  3. Starts the background monitoring scheduler only after the HTTP server is listening.
  4. On `SIGINT`/`SIGTERM`, stops the scheduler (awaiting any in-flight tick), closes the HTTP server, and disconnects Mongoose.
- **`app.js`:** Configures `helmet()`, `cors({ origin: process.env.CLIENT_URL || 'http://localhost:5173' })`, `express.json()`, and `morgan()`, exposes `GET /health`, mounts `/api/monitors`, `/api/incidents`, and `/api/dashboard`, returns JSON `404` for unknown routes, and normalizes malformed JSON, Mongoose `ValidationError`, Mongoose `CastError`, custom `httpError` instances, and unexpected `500` errors (without leaking stack traces).
- **`utils/asyncHandler.js`:** Wraps async Express 4 handlers so rejected promises forward cleanly to the global error handler.
- **`utils/httpError.js`:** Constructs structured HTTP errors with `.status` and optional `.details`.

### 3. MongoDB & Mongoose Layer
- **`config/db.js`:** Exports `connectDB`, `disconnectDB`, and `getDatabaseStatus` without auto-connecting on import. Uses `serverSelectionTimeoutMS: 5000`.
- **Models (`server/src/models/`):**
  - `Monitor`: Configuration, live health state (`unknown`/`up`/`down`), streak counters, scheduling fields (`lastCheckedAt`, `nextCheckAt`), and concurrency lock (`lockedUntil`). Compound index `{ isActive: 1, nextCheckAt: 1, lockedUntil: 1 }`.
  - `Check`: Immutable probe result per attempt. Compound index `{ monitorId: 1, checkedAt: -1 }` and 30-day TTL index `{ checkedAt: 1 }` (`expireAfterSeconds: 2592000`).
  - `Incident`: Outage record (`open`/`resolved`, `startedAt`, `resolvedAt`, `durationMs`, `lastError`). Partial unique index `{ monitorId: 1 }` where `{ status: 'open' }`.

### 4. URL Safety & DNS-Rebinding Protection (`utils/urlSafety.js`)
Outbound checks never rely solely on create-time validation (`monitorValidator.js`). Before every request, `resolveAndValidateHost()` runs:
1. Parses the URL and allows only `http:` or `https:`.
2. Blocks `localhost`, `*.localhost`, and non-public literal IP addresses.
3. For hostnames, resolves **all** DNS records via `dns.promises.lookup(hostname, { all: true, verbatim: true })`.
4. Rejects the check (`error: 'blocked'`) if **any** returned record is non-public:
   - IPv4: `0.0.0.0/8`, `10.0.0.0/8`, `100.64.0.0/10` (CGNAT), `127.0.0.0/8`, `169.254.0.0/16` (link-local/cloud metadata), `172.16.0.0/12`, `192.0.0.0/24`, `192.0.2.0/24`, `192.168.0.0/16`, `198.18.0.0/15`, `198.51.100.0/24`, `203.0.113.0/24`, `224.0.0.0/4` (multicast), `240.0.0.0/4` (reserved/broadcast).
   - IPv6: `::`, `::1`, IPv4-compatible `::x.x.x.x`, IPv4-mapped `::ffff:*` (both dotted and hex forms checked against IPv4 rules), `fc00::/7`, `fe80::/10`, `ff00::/8`, `2001:db8::/32`.
5. Returns the first validated IP address and family to pin the outbound socket.

### 5. HTTP Checking Service (`services/httpChecker.js`)
- Uses Node's built-in `http` / `https` modules with `agent: false` (no stale pooled sockets across DNS changes).
- Supports `GET` and `HEAD`.
- Supplies a custom `lookup` function pinned to the validated IP returned by `urlSafety.js`, preventing DNS rebinding between validation and TCP connect.
- Preserves the `Host` header and HTTPS TLS `servername` (SNI) for virtual-hosted targets.
- **Does not follow redirects:** `3xx` responses are returned directly and classified as `status_mismatch` unless they equal `expectedStatus`.
- Enforces `timeoutMs` via an explicit timer that destroys the request socket on expiry (`error: 'timeout'`).
- Drains response bodies (`res.resume()`) immediately to release sockets cleanly.
- Accepts dependency-injected `dnsLookup`, `httpModule`, `httpsModule`, and `now` for deterministic unit tests without weakening production safety.

### 6. Scheduler & Atomic Locking (`worker/scheduler.js`)
- Single-process polling loop running every `5000ms` (`DEFAULT_POLL_INTERVAL_MS`).
- Prevents overlapping ticks with an in-process `running` flag and tracks `activeTickPromise` for graceful shutdown.
- Claims up to `5` due active monitors per tick atomically via `Monitor.findOneAndUpdate`:
  - Matches `{ isActive: true, nextCheckAt: { $lte: now }, $or: [{ lockedUntil: null }, { lockedUntil: { $lte: now } }] }`.
  - Sets `lockedUntil = now + 60000ms`, sorted by oldest `nextCheckAt`.
- Runs claimed monitors concurrently via `Promise.allSettled`; errors are caught per monitor, logged, and release the lock with a retry delay (`min(intervalSec, 30)` seconds).

### 7. State Transition Logic (`core/stateTransition.js`)
Pure function `evaluateTransition(monitor, checkResult)` returning updated monitor fields and `incidentAction` (`'open' | 'resolve' | null`):

```mermaid
stateDiagram-v2
  [*] --> unknown
  unknown --> up : 1st successful check
  unknown --> down : consecutiveFailures >= failureThreshold\n(incidentAction = open)
  up --> up : successful check
  up --> down : consecutiveFailures >= failureThreshold\n(incidentAction = open)
  down --> down : failed check\n(updates open incident lastError)
  down --> up : consecutiveSuccesses >= recoveryThreshold\n(incidentAction = resolve)
```

Every check clears `lockedUntil: null` and sets `nextCheckAt = checkedAt + intervalSec * 1000`.

### 8. Incident Lifecycle & Shared Pipeline (`services/checkProcessor.js`)
1. Executes `performHttpCheck(monitor)`.
2. Persists a `Check` document.
3. Computes state transition via `evaluateTransition()`.
4. Updates the `Monitor` document (`returnDocument: 'after'`). If the monitor was deleted mid-flight, exits safely.
5. Manages incidents:
   - `open`: Inserts an `Incident` (`status: 'open'`, `startedAt`, `lastError`). Duplicate-key errors (`code === 11000`) from the partial unique index are caught cleanly and return the existing open incident.
   - `resolve`: Marks the open incident `resolved` with `resolvedAt` and `durationMs = Math.max(0, resolvedAt - startedAt)`.
   - Still `down` on failure: Updates `lastError` on the existing open incident without creating duplicates.

### 9. Manual Check Reuse (`POST /api/monitors/:id/check-now`)
Manual checks reuse the exact same pipeline as the scheduler:
1. Validates the ObjectId (`400` if invalid).
2. Atomically acquires `lockedUntil` (`60s` lease) only if `isActive: true` and unlocked.
   - Returns `404` if the monitor does not exist.
   - Returns `409` if inactive or already locked by the scheduler or another manual check.
3. Calls `checkProcessor.processMonitorCheck(lockedMonitor)` — inheriting all SSRF/DNS protections, check persistence, state thresholds, `nextCheckAt` scheduling, and incident handling.
4. On unexpected exception, explicitly clears `lockedUntil: null` before rethrowing.
5. Returns HTTP `200` with the actual check outcome (even if the probed endpoint failed).
