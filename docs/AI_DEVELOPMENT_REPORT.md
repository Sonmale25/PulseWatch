# AI-Assisted Development Report

This document provides an **evidence-based account** of how AI-assisted development tools were used while building **PulseWatch** for the Frigga Cloud Labs Software Developer Intern assignment.

It strictly distinguishes between:
- **Code0** (the VS Code extension initially attempted), and
- **Antigravity** (used for auditing, subsequent implementation, verification, and documentation after Code0 stalled).

No screenshots, prompts, timestamps, or successes have been fabricated.

---

## A. AI-Assisted Development Approach

PulseWatch was developed using an iterative, phased AI-assisted workflow with independent verification at each milestone:

1. **Initial Code0 attempt:** Code0 was used first to establish the project branch, initial MERN workspace scaffold, and dependency setup, with task records stored under `.code0/tasks/`.
2. **Handoff after Code0 issues:** Because Code0 encountered sandbox errors and repeatedly stalled during planning (`"getting this plan ready"`), continuing implementation inside Code0 became unreliable within the assignment timeframe.
3. **Continuation in Antigravity:** Development continued in Antigravity starting with a read-only audit of the existing repository (comparing `.code0/tasks/` claims against actual source files), followed by sequential implementation of Phases 2–5, two targeted features (24-hour uptime and manual checks), verification scripts, and documentation.
4. **Evidence over claims:** Every feature and fix was reviewed in source code and checked via offline scripts, live MongoDB Atlas integration tests, real outbound probes to `https://example.com`, and Vite production builds.

---

## B. Code0 Setup and Initial Attempts

### Evidence Found in This Repository
- **Git branch:** `code0/c-users-pranav-sonmale-code0-plans-pulsewatch-initial-infras` (single commit `5260dd7 initial commit` containing `# pulsewatch ` in `README.md`; all later work is currently uncommitted).
- **Task notes:** Three markdown notes under `.code0/tasks/`:
  - `6b28027618b0984e77148c39.md`
  - `6b281c1f1e966c2ba1d62cfa.md`
  - `6b28e49c9fdaa47ee653c6ef.md`
  - Each note states: *"The plan itself lives outside this repository — see `~/.code0/plans/`"*. Those external plan files are not part of this repository.
- **npm cache logs:** Two debug logs under `.npm-cache/_logs/`:
  - `2026-12-21T08_22_31_469Z-debug-0.log` (`npm install --cache .npm-cache`, fetching initial root/workspace dependencies including `concurrently`).
  - `2026-12-21T08_33_08_524Z-debug-0.log` (`npm install --cache .npm-cache`, re-running after updating dependencies).

### Problems Encountered
- **Sandbox-related errors (user-reported):** Initial attempts in Code0 ran into sandbox-related errors, including npm cache permission issues that required passing `--cache .npm-cache` (corroborated by the task note and `.npm-cache/_logs/`).
- **Planning stall (user-reported):** Code0 repeatedly became stuck at the `"getting this plan ready"` stage and did not reliably progress with requested tasks.
- **Incomplete task marked complete (repository-verified):** Task `6b28e49c9fdaa47ee653c6ef.md` is marked `[x] Add Mongoose connection, models, and offline schema verification`, yet the Phase 1 audit proved **only** `"mongoose": "^9.13.6"` in `server/package.json` existed. `server/src/config/db.js`, `/health` database readiness, `Monitor`/`Check`/`Incident` schemas, and the offline verification script were all absent.

Because of these issues, Code0 could not be relied on to complete core backend, monitoring, or frontend implementation.

---

## C. Code0 Activity Record

Frigga Cloud Labs requests **3–5 genuine Code0 development activities**. Based strictly on repository artifacts and the known tool history, **3 distinct Code0 task records exist under `.code0/tasks/`** — however, **only 2 produced usable, repository-evidenced output**, and **1 was incomplete / blocked despite being marked `[x]`**.

| # | Field | Record |
|---|---|---|
| **1** | **Activity** | Initial MERN project scaffold (Plan `6b28027618b0984e77148c39`) |
| | **Intended assistance** | Scaffold Express backend, Vite + React frontend, root npm workspace scripts, `.env.example`, and empty domain directories |
| | **Actual Code0 behavior** | Produced initial workspace files (`package.json`, `client/`, `server/` scaffold with `GET /health`, placeholder routes, and `.gitkeep` folders). External plan file (`~/.code0/plans/`) is not in the repo. |
| | **Independent verification** | Verified during Phase 1 audit by reading `package.json`, `server/src/app.js`, `server/src/server.js`, `client/src/App.jsx`, `client/src/styles/global.css`, and running `npm.cmd run build --workspace=client` (exit `0`, 34 modules). |
| | **Final outcome** | **Partially completed / completed scaffold** (uncommitted in Git; no per-line authorship record exists beyond the Code0 branch and task note) |

| # | Field | Record |
|---|---|---|
| **2** | **Activity** | Dependency installation workaround & initial build/health check (Plan `6b281c1f1e966c2ba1d62cfa`) |
| | **Intended assistance** | Diagnose npm cache permission failure, install dependencies using a writable cache, build client, and verify `GET /health` |
| | **Actual Code0 behavior** | Ran `npm install --cache .npm-cache` (evidenced by `.npm-cache/_logs/2026-12-21T08_22_31_469Z-debug-0.log`), leaving `node_modules/`, `package-lock.json`, and `client/dist/` in place. |
| | **Independent verification** | Client build was independently re-verified via `npm.cmd run build --workspace=client` in Phase 1 (exit `0`, 726ms). The original `/health` run from Code0 has no saved log inside the repo. |
| | **Final outcome** | **Completed** (sandbox npm cache issue required manual workaround `.npm-cache/`) |

| # | Field | Record |
|---|---|---|
| **3** | **Activity** | Mongoose connection, schemas, `/health` DB readiness, and offline verification script (Plan `6b28e49c9fdaa47ee653c6ef`) |
| | **Intended assistance** | Add `mongoose` dependency, connect to MongoDB before HTTP startup, report DB readiness on `/health`, implement `Monitor`/`Check`/`Incident` models with validators/indexes, and write an offline schema verification script |
| | **Actual Code0 behavior** | Added `"mongoose": "^9.13.6"` to `server/package.json` (evidenced by `.npm-cache/_logs/2026-12-21T08_33_08_524Z-debug-0.log`). Marked `[x]` in `.code0/tasks/6b28e49c9fdaa47ee653c6ef.md`, **but did not create** `db.js`, the three models, the `/health` DB check, or the verification script. |
| | **Independent verification** | Phase 1 audit inspected `server/src/` directly and confirmed all model/config/script files were missing (only `.gitkeep` existed). Those items were subsequently implemented in Phase 2 using Antigravity. |
| | **Final outcome** | **Blocked / Incomplete** (only dependency installation remained; marked complete inaccurately in task note) |

### Shortfall Relative to Assignment Requirement
- Frigga requests **3–5 genuine Code0 activities**.
- Only **3 Code0 task records** exist in `.code0/tasks/`, and only **2** delivered usable workspace output (both infrastructure/setup), while the **3rd** stalled/failed to deliver code despite being checked off.
- Separate user-reported UI stalls (`"getting this plan ready"`) and sandbox errors occurred outside what is captured in repo files. No screenshots or exported Code0 chat transcripts are stored in this repository.
- **Antigravity tasks below are NOT counted as Code0 activities.**

---

## D. Antigravity Usage (Separate from Code0)

After Code0 stalled, **Antigravity** was used to audit, build, test, and document the remainder of PulseWatch:

1. **Phase 1 — Repository Audit:** Inspected the scaffold, Git state, packages, and `.code0/tasks/` records; identified the discrepancy in task `6b28e49c9fdaa47ee653c6ef.md` before writing code.
2. **Phase 2 — MongoDB Integration & Models:** Created `server/src/config/db.js`, updated `server/src/server.js` (connect before listen + graceful shutdown) and `server/src/app.js` (`/health` DB readiness), implemented `Monitor`, `Check`, and `Incident` models with indexes, created `server/scripts/verify-models.js`, diagnosed two user `.env` configuration issues (root vs. `server/.env` and duplicated `MONGODB_URI=` prefix) without exposing secrets, and verified live Atlas connectivity and index creation on port `5001`.
3. **Phase 3 — REST API Implementation:** Built monitor CRUD routes/controllers/validator (including SSRF literal-host filtering and cascading delete), check history (`GET /api/monitors/:id/checks`), incidents (`GET /api/incidents`), dashboard stats (`GET /api/dashboard/stats`), Express 4 async error forwarding, and `server/scripts/verify-api.js`.
4. **Phase 4 — Monitoring Engine & Incident Detection:** Built `urlSafety.js` (all-record DNS validation + non-public IPv4/IPv6 blocking), `httpChecker.js` (IP pinning, `GET`/`HEAD`, no redirect following, strict timeout), pure `stateTransition.js`, `checkProcessor.js`, single-process `scheduler.js` with atomic `lockedUntil` leases, and `server/scripts/verify-monitoring.js`.
5. **Phase 5 — React Frontend & API Integration:** Configured Vite dev proxy, implemented centralized `services/api.js`, format utilities, `SidebarLayout`, `StatusBadge`, `StateViews`, `MonitorFormModal`, `ConfirmDialog`, and all four pages (`DashboardPage`, `MonitorsPage`, `MonitorDetailPage`, `IncidentsPage`), plus live proxy/SPA fallback/scheduler verification.
6. **Additional Targeted Features:** Added `GET /api/monitors/:id/uptime` (MongoDB 24h aggregation), `POST /api/monitors/:id/check-now` (shared atomic lock + pipeline), UI integration on Dashboard and Monitor Detail, and `server/scripts/verify-features.js`.
7. **Documentation:** Produced `README.md`, `docs/ARCHITECTURE.md`, `docs/API_REFERENCE.md`, `docs/TESTING.md`, `docs/LIMITATIONS.md`, and this report.

---

## E. Independent Verification

Generated code was not accepted without running checks against actual files, database state, and HTTP responses:

- **Mongoose schemas & indexes:** `node server/scripts/verify-models.js` (offline, 11/11 passed; caught Mongoose 9 `validateSync()` deprecation and switched to `await doc.validate()`). Live Atlas index existence was inspected directly via `collection.indexes()` for `Monitor`, `Check` (including 30-day TTL), and `Incident` (partial unique open-incident index).
- **REST API regression tests:** `node server/scripts/verify-api.js` against live MongoDB Atlas (11/11 passed; caught Mongoose 9 `new: true` deprecation and switched to `returnDocument: 'after'`).
- **Scheduler, state machine, SSRF & DNS behavior:** `node server/scripts/verify-monitoring.js` (9/9 passed), combining mocked HTTP/DNS unit tests (including IP pinning, `302` redirect handling, timeouts, private/loopback/link-local/multicast/IPv6-mapped IP blocking, and mixed DNS records) with live Atlas incident/unique-index/scheduler checks.
- **24h uptime & manual check against real endpoint:** `node server/scripts/verify-features.js` against live MongoDB Atlas and `https://example.com` (12/12 passed), covering `>50` check aggregation (`98.3%`), `>24h` exclusion, `null` uptime, real success/failure probes, failure/recovery incident transitions, simultaneous `Promise.all` race test (`[200, 409]`), and exception lock release.
- **Frontend build & proxy smoke test:** `npm.cmd run build --workspace=client` (exit `0`, 45 modules) and live Vite proxy test (`:5173` → `:5001`) confirming SPA fallback on nested routes, real scheduler execution against `https://example.com`, persisted `Check` records, dashboard stats accuracy, and cleanup.
- **What remains unverified:** Automated interactive browser UI testing (clicking modals, mobile drawer visual check, browser console errors) was blocked because Chrome remote debugging (`DevToolsActivePort`) was unavailable in this environment.

See [docs/TESTING.md](TESTING.md) for full details of each script and scope.

---

## F. Reflection

- **Benefits of AI-assisted development:** When paired with clear phase boundaries, AI tooling accelerated boilerplate setup, schema/index design, SSRF edge-case enumeration, and structured test/documentation creation.
- **Limitations of relying on an AI tool:** Tools can stall in planning (`"getting this plan ready"`), hit environment/sandbox issues (like npm cache permissions), or even **mark tasks complete when code is missing** (as seen in `.code0/tasks/6b28e49c9fdaa47ee653c6ef.md`).
- **Importance of source-code review:** Auditing the actual files before building Phase 2 prevented false assumptions and surfaced missing database/model files immediately. Inspecting Mongoose 9 warnings caught deprecated options early.
- **Importance of independent testing:** Automated assertions against real MongoDB Atlas indexes, concurrent request races, and a real public endpoint provided objective proof that the monitoring pipeline, locks, and aggregations behave as intended—while also honestly flagging what was *not* tested (interactive Chrome UI QA).
- **Why understanding the implementation matters:** Knowing how DNS-rebinding IP pinning, partial unique indexes, atomic `findOneAndUpdate` locking, and check-based vs. time-weighted uptime work allows a developer to debug failures, explain trade-offs accurately in interviews, and maintain the system safely without guessing.
