# PulseWatch

**Endpoint uptime monitoring and automatic incident detection platform built with the MERN stack.**

PulseWatch monitors HTTP/HTTPS endpoints on configurable schedules, measures response latency, persists check history in MongoDB, detects outages and recoveries using configurable thresholds, and automatically opens and resolves incidents. It includes a responsive React dashboard with live statistics, check-based 24-hour uptime metrics, and on-demand manual checks.

---

## Table of Contents

1. [Problem Statement & Motivation](#1-problem-statement--motivation)
2. [Key Features](#2-key-features)
3. [Technology Stack](#3-technology-stack)
4. [System Architecture](#4-system-architecture)
5. [Application Workflow](#5-application-workflow)
6. [Database Design](#6-database-design)
7. [API Endpoint Reference](#7-api-endpoint-reference)
8. [Project Folder Structure](#8-project-folder-structure)
9. [Prerequisites](#9-prerequisites)
10. [Environment Configuration](#10-environment-configuration)
11. [Installation & Setup](#11-installation--setup)
12. [Running the Application](#12-running-the-application)
13. [Testing & Verification](#13-testing--verification)
14. [Screenshots & Demo](#14-screenshots--demo)
15. [AI Development Experience](#15-ai-development-experience)
16. [Known Limitations & Future Improvements](#16-known-limitations--future-improvements)

---

## 1. Problem Statement & Motivation

Teams operating web services and APIs need immediate visibility when an endpoint becomes unreachable, slow, or starts returning unexpected HTTP status codes. Relying on manual checks or user complaints delays incident response and makes downtime history difficult to audit.

PulseWatch was built as a focused, full-stack solution demonstrating core reliability engineering patterns in a clean MERN architecture:

- Active HTTP/HTTPS probing with strict timeouts and redirect handling.
- Noise-resistant failure and recovery detection using consecutive thresholds rather than single-check alerts.
- Safe outbound networking with URL validation, non-public IP blocking, and DNS-rebinding mitigation.
- Atomic database-backed locking so scheduled and manual checks do not overlap.
- Data-integrity guarantees via MongoDB compound, TTL, and partial unique indexes.

---

## 2. Key Features

- **Monitor CRUD:** Create, list, view, edit (partial `PATCH` of allowed fields only), and delete monitors with cascading cleanup of associated checks and incidents.
- **Active HTTP/HTTPS Monitoring:** Real `GET` and `HEAD` requests via Node's `http`/`https` modules with configurable intervals (`30s`, `60s`, `300s`), timeouts (`1000–30000ms`), and expected HTTP status codes (`100–599`). Redirects are not followed automatically.
- **Automatic Scheduler with Atomic Locking:** Single-process polling loop (every `5s`) that atomically claims up to 5 due active monitors using `lockedUntil` leases and shuts down gracefully on `SIGINT`/`SIGTERM`.
- **Threshold-Based State Machine:** Transitions monitors across `unknown`, `up`, and `down` using configurable `failureThreshold` (`1–10`) and `recoveryThreshold` (`1–10`).
- **Automatic Incident Lifecycle:** Opens an incident when a monitor transitions to `down` (protected by a partial unique index to prevent duplicates), updates `lastError` on ongoing failures, and resolves the incident with `resolvedAt` and `durationMs` upon recovery.
- **Check History Persistence:** Stores every check attempt in MongoDB with timestamp, success flag, HTTP status code, latency (`ms`), and error enum (`timeout`, `dns`, `connection`, `status_mismatch`, `blocked`). Automatically expired after 30 days via a TTL index.
- **24-Hour Check-Based Uptime:** MongoDB aggregation over all checks in the previous 24 hours (not capped at the latest 50 history rows), returning `null` (`N/A` in the UI) when no checks exist.
- **Manual "Run Check Now":** Reuses the exact same atomic locking, HTTP checker, SSRF protections, state machine, and incident processor as the background scheduler; returns HTTP `409` if the monitor is inactive or already locked.
- **SSRF & DNS-Rebinding Protections:** Validates URLs at API write time and resolves/validates *all* DNS records before every outbound probe, rejecting loopback, private, link-local/metadata, CGNAT, multicast, and reserved IPv4/IPv6 addresses, and pinning the socket lookup to the validated IP.
- **Responsive Dashboard UI:** SaaS-style dark sidebar with light content canvas featuring live summary stats (auto-refreshing every 20s), searchable/filterable monitor management, monitor detail views with check history, and Open/Resolved incident filtering.

---

## 3. Technology Stack

| Layer | Technology | Version (`package.json`) | Purpose |
|---|---|---|---|
| **Runtime** | Node.js | `>=20.19.0` (verified on `v22.17.1`) | Backend runtime and workspace tooling |
| **Monorepo** | npm Workspaces | `10+` | Manages `client` and `server` packages |
| **Frontend** | React + React DOM | `^18.3.1` | Component-based UI |
| **Routing** | React Router DOM | `^6.30.1` | Client-side routing |
| **Build Tool** | Vite + `@vitejs/plugin-react` | `^5.4.19` / `^4.7.0` | Dev server with API proxy and production bundling |
| **Backend** | Express | `^4.21.2` | REST API and middleware pipeline (CommonJS) |
| **Database** | MongoDB / Mongoose | `^9.13.6` | Persistence, schema validation, indexes, aggregation |
| **Security & Logging** | `helmet`, `cors`, `morgan`, `dotenv` | `^8.1.0`, `^2.8.5`, `^1.10.1`, `^16.6.1` | HTTP security headers, CORS, request logging, env loading |
| **Dev Utilities** | `concurrently`, `nodemon` | `^9.2.1`, `^3.1.10` | Parallel dev servers and backend auto-reload |

---

## 4. System Architecture

```mermaid
flowchart LR
  Browser["React SPA\n(Vite :5173)"] -->|"/api/* & /health"| API["Express REST API\n(server :5000)"]
  API --> Validator["monitorValidator\n(URL & field validation)"]
  API --> DB[("MongoDB Atlas\nMonitor · Check · Incident")]
  API -->|"POST /check-now"| Processor["checkProcessor\n(shared pipeline)"]
  Scheduler["Single-Process Scheduler\n(5s poll, atomic lock)"] -->|"Claims due active monitors"| DB
  Scheduler --> Processor
  Processor --> Safety["urlSafety\n(DNS resolve & IP filter)"]
  Processor --> Checker["httpChecker\n(GET/HEAD, pinned IP, no redirects)"]
  Processor --> State["stateTransition\n(thresholds & nextCheckAt)"]
  Checker --> Targets["Monitored Public\nHTTP/HTTPS Endpoints"]
  Processor --> DB
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for a detailed breakdown of module responsibilities, DNS-rebinding mitigation, atomic locking, and incident lifecycle.

---

## 5. Application Workflow

```mermaid
flowchart TD
  Start["Monitor due (scheduler) OR\nRun Check Now (API)"] --> Claim["Atomically set lockedUntil\n(only if isActive=true & unlocked)"]
  Claim --> Resolve["Resolve DNS & validate\nall returned IPs are public"]
  Resolve -->|"Blocked / DNS fail"| SaveCheck["Persist Check document\n(ok=false, error=blocked|dns)"]
  Resolve -->|"Public IP validated"| Probe["Send HTTP/HTTPS request\n(pinned IP, timeout, no redirects)"]
  Probe --> SaveCheck["Persist Check document\n(ok, statusCode, latencyMs, error)"]
  SaveCheck --> Eval["evaluateTransition()\nUpdate streaks, state, nextCheckAt, clear lock"]
  Eval --> UpdateMon["Update Monitor in MongoDB"]
  UpdateMon --> Incident{"incidentAction?"}
  Incident -->|"open"| OpenInc["Create open Incident\n(partial unique index prevents dupes)"]
  Incident -->|"resolve"| ResolveInc["Mark open Incident resolved\n(resolvedAt, durationMs)"]
  Incident -->|"none & still down"| FreshErr["Update lastError on open Incident"]
```

---

## 6. Database Design

PulseWatch uses three Mongoose collections with explicit validation and indexes:

### `Monitor` (`server/src/models/Monitor.js`)
- Stores endpoint configuration (`name`, `url`, `method`, `intervalSec`, `timeoutMs`, `expectedStatus`, `failureThreshold`, `recoveryThreshold`, `isActive`) and live runtime state (`state`, `consecutiveFailures`, `consecutiveSuccesses`, `streakStartedAt`, `lastCheckedAt`, `nextCheckAt`, `lockedUntil`).
- **Timestamps:** `createdAt`, `updatedAt`.
- **Index:** `{ isActive: 1, nextCheckAt: 1, lockedUntil: 1 }` to support atomic due-monitor claims.

### `Check` (`server/src/models/Check.js`)
- Stores one document per probe attempt: `monitorId` (ref `Monitor`), `checkedAt`, `ok`, `statusCode` (nullable), `latencyMs` (nullable), `error` (`null` | `timeout` | `dns` | `connection` | `status_mismatch` | `blocked`).
- **Indexes:**
  - `{ monitorId: 1, checkedAt: -1 }` for fast check history and 24-hour uptime aggregations.
  - `{ checkedAt: 1 }` with `expireAfterSeconds: 2592000` (30-day TTL automatic cleanup).

### `Incident` (`server/src/models/Incident.js`)
- Stores outage records: `monitorId` (ref `Monitor`), `status` (`open` | `resolved`), `startedAt`, `resolvedAt` (nullable), `durationMs` (nullable), `lastError` (nullable), `acknowledgedAt` (nullable), `notes` (optional).
- **Timestamps:** `createdAt`, `updatedAt`.
- **Partial Unique Index:** `{ monitorId: 1 }` with `unique: true` and `partialFilterExpression: { status: 'open' }`, guaranteeing at most one open incident per monitor at the database level.

---

## 7. API Endpoint Reference

All successful API responses wrap payloads in `{ "data": ... }`. Errors return `{ "error": { "message": "...", "status": <code>, "details": [...] } }`.

| Method | Endpoint | Description | Success Status |
|---|---|---|---|
| `GET` | `/health` | API and MongoDB readiness (`200` connected, `503` degraded) | `200` / `503` |
| `POST` | `/api/monitors` | Create a new monitor | `201` |
| `GET` | `/api/monitors` | List all monitors (newest first) | `200` |
| `GET` | `/api/monitors/:id` | Get monitor configuration and status | `200` |
| `PATCH` | `/api/monitors/:id` | Update supplied allowed fields only | `200` |
| `DELETE` | `/api/monitors/:id` | Delete monitor and cascade to checks & incidents | `200` |
| `GET` | `/api/monitors/:id/checks` | Latest 50 check records (newest first) | `200` |
| `GET` | `/api/monitors/:id/uptime` | 24-hour check-based uptime summary | `200` |
| `POST` | `/api/monitors/:id/check-now` | Run an immediate locked check via the monitoring engine | `200` |
| `GET` | `/api/incidents` | List incidents (newest first; optional `?status=open\|resolved`) | `200` |
| `GET` | `/api/dashboard/stats` | Monitor state counts and open incident count | `200` |

> **Note on 24h uptime:** `GET /api/monitors/:id/uptime` calculates `uptimePercentage = (successfulChecks / totalChecks) * 100` across all checks in the previous 24 hours, rounded to 1 decimal place (`null` if no checks). This is a **check-based availability estimate**, not a time-weighted SLA calculation.

Full request/response examples and error codes are documented in [docs/API_REFERENCE.md](docs/API_REFERENCE.md).

---

## 8. Project Folder Structure

```text
PulseWatch/
├── .env.example                 # Placeholder environment variables
├── .gitignore
├── package.json                 # Root npm workspaces configuration & scripts
├── README.md
├── docs/
│   ├── API_REFERENCE.md         # Full REST API documentation
│   ├── ARCHITECTURE.md          # Component architecture & workflow diagrams
│   ├── LIMITATIONS.md           # Verified limitations & future work
│   └── TESTING.md               # Verification scripts, scope, and test results
├── client/                      # React 18 + Vite frontend (ES modules)
│   ├── index.html
│   ├── package.json
│   ├── vite.config.js           # Dev proxy for /api and /health
│   └── src/
│       ├── App.jsx              # Client routes
│       ├── main.jsx
│       ├── components/
│       │   ├── ConfirmDialog.jsx
│       │   ├── MonitorFormModal.jsx
│       │   ├── SidebarLayout.jsx
│       │   ├── StateViews.jsx
│       │   └── StatusBadge.jsx
│       ├── pages/
│       │   ├── DashboardPage.jsx
│       │   ├── IncidentsPage.jsx
│       │   ├── MonitorDetailPage.jsx
│       │   └── MonitorsPage.jsx
│       ├── services/
│       │   └── api.js           # Centralized fetch client & ApiError
│       ├── styles/
│       │   └── global.css
│       └── utils/
│           └── format.js        # Date, interval, latency, duration, uptime formatters
└── server/                      # Express + Mongoose backend (CommonJS)
    ├── package.json
    ├── scripts/
    │   ├── verify-api.js        # Live API CRUD/validation/cascade tests
    │   ├── verify-features.js   # Live 24h uptime & check-now tests
    │   ├── verify-models.js     # Offline Mongoose schema & index tests
    │   └── verify-monitoring.js # Unit (mocked HTTP/DNS) + live DB/scheduler tests
    └── src/
        ├── app.js               # Express app, middleware, routes, global error handler
        ├── server.js            # Startup (DB -> HTTP -> scheduler) & graceful shutdown
        ├── config/
        │   └── db.js            # Mongoose connection & readiness helper
        ├── controllers/
        │   ├── dashboardController.js
        │   ├── incidentController.js
        │   └── monitorController.js
        ├── core/
        │   └── stateTransition.js # Pure failure/recovery threshold state machine
        ├── models/
        │   ├── Check.js
        │   ├── Incident.js
        │   └── Monitor.js
        ├── routes/
        │   ├── dashboardRoutes.js
        │   ├── incidentRoutes.js
        │   └── monitorRoutes.js
        ├── services/
        │   ├── checkProcessor.js  # Check persistence, state updates & incidents
        │   └── httpChecker.js     # Outbound HTTP/HTTPS probe with IP pinning
        ├── utils/
        │   ├── asyncHandler.js
        │   ├── httpError.js
        │   └── urlSafety.js       # Non-public IPv4/IPv6 & DNS validation
        ├── validators/
        │   └── monitorValidator.js
        └── worker/
            └── scheduler.js       # Single-process polling scheduler
```

---

## 9. Prerequisites

- **Node.js** `20.19+` or `22.12+` (root `package.json` specifies `>=20.19.0`)
- **npm** `10+`
- **MongoDB** (local instance or MongoDB Atlas cluster reachable via `MONGODB_URI`)

---

## 10. Environment Configuration

Copy `.env.example` into `server/.env` (the backend specifically loads `server/.env`):

| Variable | Required | Default | Description |
|---|---|---|---|
| `MONGODB_URI` | **Yes** | — | MongoDB connection string (`mongodb://...` or `mongodb+srv://...`). Server refuses to start if missing or unreachable. |
| `PORT` | No | `5000` | Port for the Express API server. |
| `CLIENT_URL` | No | `http://localhost:5173` | Allowed CORS origin for browser requests. |
| `JWT_SECRET` | No | — | Placeholder reserved for future authentication (not currently used). |

Optional frontend environment variables (in `client/.env`):

| Variable | Default | Description |
|---|---|---|
| `VITE_API_PROXY_TARGET` | `http://localhost:5000` | Vite dev-server proxy destination for `/api` and `/health`. |
| `VITE_API_BASE_URL` | `""` (same origin) | Optional explicit API origin for production builds served separately from the API. |

> **Security note:** `.env` and `.env.*` (except `.env.example`) are ignored by Git. Never commit real credentials or connection strings.

---

## 11. Installation & Setup

1. Clone the repository and enter the project directory:
   ```bash
   git clone https://github.com/Sonmale25/PulseWatch.git
   cd PulseWatch
   ```

2. Install all workspace dependencies from the repository root:
   ```bash
   npm install
   ```
   *(On Windows PowerShell, if `npm.ps1` is blocked by execution policy, use `npm.cmd` instead.)*

3. Create `server/.env` from `.env.example` and configure your `MONGODB_URI`:
   ```bash
   cp .env.example server/.env
   ```
   *(Windows PowerShell: `Copy-Item .env.example server/.env`)*

---

## 12. Running the Application

Run both the backend API and Vite frontend concurrently from the root:

```bash
npm run dev
```

Or run them in separate terminals:

```bash
npm run dev:server   # Express API on http://localhost:5000 (with nodemon)
npm run dev:client   # Vite dev server on http://localhost:5173
```

**Production build & start:**

```bash
npm run build                        # Builds React SPA to client/dist
npm run start --workspace=server     # Starts Express API + scheduler
```

Verify API and database readiness at `http://localhost:5000/health` (returns HTTP `200` with `database.status: "connected"` when MongoDB is reachable, or HTTP `503` otherwise).

---

## 13. Testing & Verification

PulseWatch includes four targeted Node verification scripts plus the Vite production build check:

| Command | Requires MongoDB? | Scope |
|---|---|---|
| `node server/scripts/verify-models.js` | No (offline) | Mongoose model imports, required/enum/range validators, timestamps, indexes, `db.js` import safety |
| `node server/scripts/verify-api.js` | Yes (`server/.env`) | Live REST API CRUD, SSRF URL rejection, PATCH validation, 400/404 handling, incident filters, dashboard stats, cascading delete |
| `node server/scripts/verify-monitoring.js` | Yes (`server/.env`) | Unit tests (mocked HTTP/DNS, IP pinning, redirects, timeouts, SSRF ranges, state machine) + live DB incident/lock/scheduler tests |
| `node server/scripts/verify-features.js` | Yes (`server/.env`) | Live 24h uptime aggregation (`>50` checks, `>24h` exclusion, `null` case) + live manual `check-now` (real `https://example.com` probes, concurrency race, exception lock release) |
| `npm.cmd run build --workspace=client` | No | Verifies React production bundle compiles cleanly |

See [docs/TESTING.md](docs/TESTING.md) for the exact breakdown of mocked vs. live checks and recorded historical verification results.

---

## 14. Screenshots & Demo

Genuine screenshots captured from the running PulseWatch application against MongoDB Atlas (a hosted live demo URL is not currently published; run locally via [Running the Application](#12-running-the-application)):

### Dashboard
Summary cards, live monitor overview with 24-hour check-based uptime and latency, and recent incidents panel.

![PulseWatch Dashboard](docs/screenshots/dashboard.jpeg)

### Add Monitor Modal
Validated endpoint creation form with HTTP method, interval, timeout, expected status, thresholds, and active toggle.

![PulseWatch Add Monitor Modal](docs/screenshots/add-monitor.jpeg)

### Monitors
Monitor management table with search, status filters, schedule state, and quick actions (`Details`, `Edit`, `Delete`).

![PulseWatch Monitors Page](docs/screenshots/monitors.jpeg)

### Monitor Details & Check History
Configuration summary, 24-hour check-based uptime, **Run Check Now** control, and persisted check history table. *(Check history is displayed within the Monitor Details page rather than as a separate page.)*

![PulseWatch Monitor Details and Check History](docs/screenshots/monitor-details.jpeg)

---

## 15. AI Development Experience

PulseWatch was developed using two AI-assisted tools—**Code0** (initial setup attempts) and **Antigravity** (audit, Phases 2–5 implementation, additional features, verification, and documentation).

- **Code0:** Three task notes exist under `.code0/tasks/`, covering the initial MERN scaffold and an npm cache workaround (`.npm-cache/`). Code0 experienced sandbox-related errors and stalled at `"getting this plan ready"`, and its third task record (`6b28e49c9fdaa47ee653c6ef.md`) was marked complete even though only the `mongoose` package dependency was added.
- **Antigravity:** Took over with a read-only audit and completed MongoDB integration, Mongoose models, REST APIs, SSRF-safe monitoring engine, scheduler, React dashboard, 24h uptime, manual checks, automated verification scripts, and documentation.

For an evidence-based breakdown—including the Code0 activity table, shortfall relative to the 3–5 activity target, independent verification steps, and engineering reflection—see [docs/AI_DEVELOPMENT_REPORT.md](docs/AI_DEVELOPMENT_REPORT.md).

---

## 16. Known Limitations & Future Improvements

Current limitations include:
- Single-process scheduler (not distributed across multiple worker instances).
- No authentication, authorization, or multi-user monitor isolation.
- No email, SMS, Slack, or webhook alert notifications.
- No server-side pagination on monitor or incident lists.
- Check-based 24-hour uptime estimate rather than time-weighted SLA calculation.
- Check history expires automatically after 30 days via MongoDB TTL index.
- Dashboard caps parallel latency/uptime lookups at 10 checked monitors per refresh.
- Multi-record DNS responses pin the first validated IP address (`records[0]`).
- Automated visual browser QA has not yet been executed in Chrome.

See [docs/LIMITATIONS.md](docs/LIMITATIONS.md) for detailed explanations and recommended next steps.
