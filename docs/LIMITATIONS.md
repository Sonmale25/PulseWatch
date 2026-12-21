# Known Limitations & Future Improvements

This document lists verified limitations in the current PulseWatch implementation to keep expectations clear for reviewers and future work.

---

### 1. Single-Process Scheduler
- The monitoring scheduler (`server/src/worker/scheduler.js`) runs inside the same Node.js process as the Express API using `setInterval` every `5000ms` (claiming up to `5` monitors per tick).
- While `lockedUntil` leases reduce duplicate execution, there is no distributed queue (e.g., Redis/BullMQ), dedicated worker service, or leader election.
- **Future improvement:** Move the scheduler into an independent worker process or queue system if scaling horizontally across multiple API instances.

### 2. No Authentication or Multi-User Support
- There are no user accounts, login/registration endpoints, JWT middleware, or per-user monitor ownership. (`JWT_SECRET` in `.env.example` is an unused placeholder.)
- Anyone with access to the API or dashboard can view, create, edit, or delete all monitors.
- **Future improvement:** Add authentication, scoped monitor ownership, and role-based access control.

### 3. No Alert Notifications
- PulseWatch detects outages and automatically creates/resolves `Incident` records in MongoDB, but does not send email, SMS, Slack, Discord, or webhook notifications.
- **Future improvement:** Add configurable notification channels triggered on `incidentAction: 'open'` and `'resolve'`.

### 4. No Server-Side Pagination
- `GET /api/monitors` and `GET /api/incidents` return all matching documents without `limit`/`skip` or cursor pagination.
- `GET /api/monitors/:id/checks` is fixed to the latest `50` records.
- **Future improvement:** Add pagination query parameters to monitor, incident, and check history endpoints as dataset sizes grow.

### 5. Check-Based Uptime (Not Time-Weighted SLA)
- `GET /api/monitors/:id/uptime` calculates `(successfulChecks / totalChecks) * 100` over the previous 24 hours.
- Each check is weighted equally regardless of interval changes, missed scheduler ticks, or extra manual `Run Check Now` invocations.
- **Future improvement:** Compute time-weighted availability from incident durations or check-interval spans for true SLA reporting.

### 6. 30-Day Check History Retention (TTL)
- The `Check` collection defines a MongoDB TTL index on `checkedAt` with `expireAfterSeconds: 2592000` (30 days). MongoDB's background TTL monitor automatically removes older checks asynchronously (so deletion timing is approximate, typically within ~60 seconds of expiry).
- Long-term uptime or latency trends beyond 30 days are not archived.
- **Future improvement:** Add daily/hourly roll-up aggregations if longer historical reporting is needed.

### 7. Dashboard Per-Refresh Lookup Cap
- Because `GET /api/monitors` does not include latest latency or 24-hour uptime directly, `DashboardPage.jsx` issues parallel `GET /api/monitors/:id/checks` and `GET /api/monitors/:id/uptime` calls for at most **10 checked monitors** per refresh (`MAX_LATENCY_LOOKUPS = 10`).
- Monitors beyond the first 10 checked entries display `N/A` / `—` for uptime and latency on the Dashboard overview table (their full values remain available on each monitor's detail page).
- **Future improvement:** Include latest latency and optional 24h summary stats in a single backend aggregation endpoint.

### 8. Client-Side Incident Filtering on Monitor Detail Page
- `GET /api/incidents` supports filtering by `?status=open|resolved` but not by `monitorId`.
- `MonitorDetailPage.jsx` fetches `/api/incidents` and filters matching incidents in the browser.
- **Future improvement:** Add an optional `?monitorId=<id>` query parameter to `GET /api/incidents`.

### 9. IPv6 / Multi-Record DNS Pinning
- `resolveAndValidateHost()` (`server/src/utils/urlSafety.js`) validates *every* address returned by DNS lookup (blocking the whole check if any address is non-public), then pins the outbound connection to the **first** validated record (`records[0]`).
- If `records[0]` is unreachable (for example, an IPv6 address in an IPv4-only runtime environment) while a later record in the response is reachable, the check fails as `connection` without falling back to the remaining validated records.
- **Future improvement:** Add bounded fallback across validated records on connection failure.

### 10. Limited Stored Error Context on Checks
- `Check.error` stores only the enum category (`timeout`, `dns`, `connection`, `status_mismatch`, `blocked`), without a separate free-text diagnostic message or TLS certificate expiry detail.
- Redirect responses (`3xx`) are intentionally not followed and are reported as `status_mismatch` unless `expectedStatus` matches.

### 11. Interactive Visual Browser QA Pending
- While production builds, live API calls, real scheduler checks, and Vite proxy/SPA route fallbacks were verified programmatically, automated interactive browser testing (clicking modals, checking console errors, inspecting mobile drawer rendering at `390px`) could not be executed in this environment because Chrome remote debugging (`DevToolsActivePort`) was unavailable.
- A manual visual walkthrough at `http://localhost:5173/` is recommended before final submission.
