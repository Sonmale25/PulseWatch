# PulseWatch API Reference

Base URL (local development): `http://localhost:5000` (proxied automatically at `http://localhost:5173/api` and `/health` during Vite dev).

All responses are JSON.
- **Success envelope (all `/api/*` endpoints):** `{ "data": <payload> }`
- **Error envelope:** `{ "error": { "message": "<string>", "status": <number>, "details": [<string>, ...] } }` (`details` is included only when field-level validation errors are present)
- **Unknown routes:** HTTP `404` `{ "error": { "message": "Route not found", "status": 404 } }`
- **Malformed JSON bodies:** HTTP `400` `{ "error": { "message": "Invalid JSON request body", "status": 400 } }`

---

## Health Check

### `GET /health`
Reports API status and current MongoDB connection readiness.

- **Success (`200 OK` when connected):**
  ```json
  {
    "status": "ok",
    "service": "PulseWatch API",
    "database": {
      "status": "connected",
      "readyState": 1
    }
  }
  ```
- **Degraded (`503 Service Unavailable` when disconnected/connecting/disconnecting):**
  ```json
  {
    "status": "degraded",
    "service": "PulseWatch API",
    "database": {
      "status": "disconnected",
      "readyState": 0
    }
  }
  ```

---

## Monitor Management

### Validation Rules (`POST` and `PATCH`)
Defined in `server/src/validators/monitorValidator.js`:

| Field | Required on `POST` | Rules / Allowed Values | Model Default |
|---|---|---|---|
| `name` | Yes | Non-empty string, max `100` characters (trimmed) | — |
| `url` | Yes | Valid `http:` or `https:` URL (trimmed); blocks `localhost`, `*.localhost`, loopback, and private/link-local IPv4 & IPv6 literals | — |
| `method` | No | `GET` or `HEAD` | `"GET"` |
| `intervalSec` | No | `30`, `60`, or `300` | `60` |
| `timeoutMs` | No | Integer between `1000` and `30000` | `5000` |
| `expectedStatus` | No | Integer between `100` and `599` | `200` |
| `failureThreshold` | No | Integer between `1` and `10` | `3` |
| `recoveryThreshold` | No | Integer between `1` and `10` | `2` |
| `isActive` | No | Boolean | `true` |

Any unsupported field (such as `state`, `lockedUntil`, or unknown keys) is rejected with HTTP `400`. `PATCH` validates only supplied fields and rejects empty objects `{}`.

---

### `POST /api/monitors`
Creates a new monitor.

- **Request body:**
  ```json
  {
    "name": "Example API",
    "url": "https://example.com/health",
    "method": "GET",
    "intervalSec": 60,
    "timeoutMs": 5000,
    "expectedStatus": 200,
    "failureThreshold": 3,
    "recoveryThreshold": 2,
    "isActive": true
  }
  ```
- **Success (`201 Created`):**
  ```json
  {
    "data": {
      "_id": "6b29030a73b808dd870f44c8",
      "name": "Example API",
      "url": "https://example.com/health",
      "method": "GET",
      "intervalSec": 60,
      "timeoutMs": 5000,
      "expectedStatus": 200,
      "failureThreshold": 3,
      "recoveryThreshold": 2,
      "isActive": true,
      "state": "unknown",
      "consecutiveFailures": 0,
      "consecutiveSuccesses": 0,
      "streakStartedAt": null,
      "lastCheckedAt": null,
      "nextCheckAt": "2026-12-21T11:00:00.000Z",
      "lockedUntil": null,
      "createdAt": "2026-12-21T11:00:00.000Z",
      "updatedAt": "2026-12-21T11:00:00.000Z",
      "__v": 0
    }
  }
  ```
- **Errors:**
  - `400 Bad Request` — Invalid JSON, missing required fields, blocked URL, out-of-range numbers, invalid enums, or unsupported fields.

---

### `GET /api/monitors`
Lists all monitors sorted newest first (`createdAt: -1`). No pagination or query filters are implemented on this endpoint.

- **Success (`200 OK`):**
  ```json
  {
    "data": [
      {
        "_id": "6b29030a73b808dd870f44c8",
        "name": "Example API",
        "url": "https://example.com/health",
        "method": "GET",
        "intervalSec": 60,
        "timeoutMs": 5000,
        "expectedStatus": 200,
        "failureThreshold": 3,
        "recoveryThreshold": 2,
        "isActive": true,
        "state": "up",
        "consecutiveFailures": 0,
        "consecutiveSuccesses": 1,
        "streakStartedAt": "2026-12-21T11:00:05.000Z",
        "lastCheckedAt": "2026-12-21T11:00:05.000Z",
        "nextCheckAt": "2026-12-21T11:01:05.000Z",
        "lockedUntil": null,
        "createdAt": "2026-12-21T11:00:00.000Z",
        "updatedAt": "2026-12-21T11:00:05.000Z",
        "__v": 0
      }
    ]
  }
  ```

---

### `GET /api/monitors/:id`
Returns a single monitor by MongoDB ObjectId.

- **Path parameter:** `id` — valid MongoDB ObjectId.
- **Success (`200 OK`):** `{ "data": <Monitor> }`
- **Errors:**
  - `400 Bad Request` — Invalid monitor ID.
  - `404 Not Found` — Monitor does not exist.

---

### `PATCH /api/monitors/:id`
Updates one or more allowed configuration fields on an existing monitor.

- **Path parameter:** `id` — valid MongoDB ObjectId.
- **Request body (partial example):**
  ```json
  {
    "name": "Example API Updated",
    "intervalSec": 300,
    "isActive": false
  }
  ```
- **Success (`200 OK`):** `{ "data": <Updated Monitor> }`
- **Errors:**
  - `400 Bad Request` — Invalid monitor ID, empty body, unsupported field, or validation failure.
  - `404 Not Found` — Monitor does not exist.

---

### `DELETE /api/monitors/:id`
Deletes a monitor and cascades deletion to all associated `Check` and `Incident` documents.

- **Path parameter:** `id` — valid MongoDB ObjectId.
- **Success (`200 OK`):**
  ```json
  {
    "data": {
      "id": "6b29030a73b808dd870f44c8",
      "deletedChecks": 12,
      "deletedIncidents": 1
    }
  }
  ```
- **Errors:**
  - `400 Bad Request` — Invalid monitor ID.
  - `404 Not Found` — Monitor does not exist.

---

## Check History

### `GET /api/monitors/:id/checks`
Returns the latest **50** check records for a monitor, sorted newest first (`checkedAt: -1`).

- **Path parameter:** `id` — valid MongoDB ObjectId.
- **Success (`200 OK`):**
  ```json
  {
    "data": [
      {
        "_id": "6b290ae56b9b2f103b07f801",
        "monitorId": "6b29030a73b808dd870f44c8",
        "checkedAt": "2026-12-21T11:17:54.274Z",
        "ok": true,
        "statusCode": 200,
        "latencyMs": 44,
        "error": null,
        "__v": 0
      }
    ]
  }
  ```
  Allowed `error` values when `ok` is `false`: `"timeout"`, `"dns"`, `"connection"`, `"status_mismatch"`, `"blocked"`.
  Returns `{ "data": [] }` if the monitor exists but has no checks yet.
- **Errors:**
  - `400 Bad Request` — Invalid monitor ID.
  - `404 Not Found` — Monitor does not exist.

---

## Uptime

### `GET /api/monitors/:id/uptime`
Aggregates all `Check` documents for the monitor over the previous **24 hours** (not capped at the latest 50 rows).

Formula: `uptimePercentage = (successfulChecks / totalChecks) * 100`, rounded to 1 decimal place. This is a **check-based availability estimate**, not a time-weighted SLA calculation.

- **Path parameter:** `id` — valid MongoDB ObjectId.
- **Success (`200 OK` — checks exist):**
  ```json
  {
    "data": {
      "period": "24h",
      "uptimePercentage": 98.3,
      "totalChecks": 60,
      "successfulChecks": 59,
      "failedChecks": 1
    }
  }
  ```
- **Success (`200 OK` — no checks in the last 24h):**
  ```json
  {
    "data": {
      "period": "24h",
      "uptimePercentage": null,
      "totalChecks": 0,
      "successfulChecks": 0,
      "failedChecks": 0
    }
  }
  ```
- **Errors:**
  - `400 Bad Request` — Invalid monitor ID.
  - `404 Not Found` — Monitor does not exist.

---

## Manual Check

### `POST /api/monitors/:id/check-now`
Atomically acquires the monitor's `lockedUntil` lease and runs an immediate check through the shared `checkProcessor` / `httpChecker` pipeline (preserving SSRF and DNS-rebinding checks, state-transition thresholds, incident handling, and `nextCheckAt` scheduling).

A failed endpoint probe (e.g., timeout or status mismatch) is still a successfully executed manual check and returns HTTP `200` with `check.ok: false`.

- **Path parameter:** `id` — valid MongoDB ObjectId.
- **Success (`200 OK`):**
  ```json
  {
    "data": {
      "check": {
        "_id": "6b290d03b2841f323b19bc70",
        "checkedAt": "2026-12-21T11:25:00.123Z",
        "ok": true,
        "statusCode": 200,
        "latencyMs": 48,
        "error": null
      },
      "monitorState": "up",
      "previousState": "unknown",
      "incidentAction": null
    }
  }
  ```
  `incidentAction` is `"open"`, `"resolve"`, or `null`.
- **Errors:**
  - `400 Bad Request` — Invalid monitor ID.
  - `404 Not Found` — Monitor does not exist.
  - `409 Conflict` — Monitor is inactive, or another scheduled/manual check currently holds the lock.
  - `500 Internal Server Error` — Unexpected processing error (lock is released before returning).

---

## Incident Management

### `GET /api/incidents`
Lists incidents sorted newest first (`startedAt: -1`) with populated monitor summary fields (`name`, `url`, `state`, `isActive`).

- **Optional query parameter:** `status` — `"open"` or `"resolved"`.
- **Success (`200 OK`):**
  ```json
  {
    "data": [
      {
        "_id": "6b290335c9d52072e0202ed0",
        "monitorId": {
          "_id": "6b290335c9d52072e0202ec9",
          "name": "Example API",
          "url": "https://example.com/health",
          "state": "down",
          "isActive": true
        },
        "status": "open",
        "startedAt": "2026-12-21T11:10:00.000Z",
        "resolvedAt": null,
        "durationMs": null,
        "lastError": "status_mismatch",
        "acknowledgedAt": null,
        "createdAt": "2026-12-21T11:10:00.000Z",
        "updatedAt": "2026-12-21T11:10:00.000Z",
        "__v": 0
      }
    ]
  }
  ```
- **Errors:**
  - `400 Bad Request` — Invalid `status` query parameter (anything other than `open` or `resolved`).

---

## Dashboard Statistics

### `GET /api/dashboard/stats`
Returns aggregated monitor counts by `state` and the count of currently open incidents.

- **Success (`200 OK`):**
  ```json
  {
    "data": {
      "totalMonitors": 4,
      "upMonitors": 3,
      "downMonitors": 1,
      "unknownMonitors": 0,
      "openIncidents": 1
    }
  }
  ```
- **Errors:**
  - `500 Internal Server Error` — Unexpected database error.
