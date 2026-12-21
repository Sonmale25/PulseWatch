const assert = require('assert');
const mongoose = require('mongoose');

const { connectDB, getDatabaseStatus } = require('../src/config/db');
const Monitor = require('../src/models/Monitor');
const Check = require('../src/models/Check');
const Incident = require('../src/models/Incident');

async function assertValidationError(doc, expectedFields, label) {
  let err;
  try {
    await doc.validate();
  } catch (caught) {
    err = caught;
  }

  assert.ok(err, `Expected validation error for: ${label}`);
  for (const field of expectedFields) {
    assert.ok(
      err.errors && err.errors[field],
      `Expected validation error on field "${field}" for: ${label}. Got: ${err.errors ? Object.keys(err.errors).join(', ') : err.message}`,
    );
  }
}

async function assertValid(doc, label) {
  await assert.doesNotReject(
    () => doc.validate(),
    `Expected valid document for ${label}`,
  );
}

function findIndex(schema, targetKeys) {
  const expected = JSON.stringify(targetKeys);
  return schema.indexes().find(([keys]) => JSON.stringify(keys) === expected);
}

async function run() {
  const passed = [];

  // 1. Importing db module must not connect automatically
  const initialStatus = getDatabaseStatus();
  assert.strictEqual(initialStatus.readyState, 0, 'Expected disconnected state on import');
  assert.strictEqual(initialStatus.connected, false);
  passed.push('db module does not auto-connect on import');

  // 2. connectDB rejects clearly when MONGODB_URI is missing
  await assert.rejects(
    () => connectDB(''),
    /Missing MONGODB_URI environment variable/,
    'Expected clear error when MONGODB_URI is empty',
  );
  passed.push('connectDB throws clear error when MONGODB_URI is missing');

  // 3. Monitor model: valid defaults & custom fields
  const monitor = new Monitor({
    name: 'Example API',
    url: 'https://example.com/health',
  });
  await assertValid(monitor, 'Monitor with required fields only');
  assert.strictEqual(monitor.method, 'GET');
  assert.strictEqual(monitor.intervalSec, 60);
  assert.strictEqual(monitor.timeoutMs, 5000);
  assert.strictEqual(monitor.expectedStatus, 200);
  assert.strictEqual(monitor.failureThreshold, 3);
  assert.strictEqual(monitor.recoveryThreshold, 2);
  assert.strictEqual(monitor.isActive, true);
  assert.strictEqual(monitor.state, 'unknown');
  assert.strictEqual(monitor.consecutiveFailures, 0);
  assert.strictEqual(monitor.consecutiveSuccesses, 0);
  assert.strictEqual(monitor.streakStartedAt, null);
  assert.strictEqual(monitor.lastCheckedAt, null);
  assert.ok(monitor.nextCheckAt instanceof Date);
  assert.strictEqual(monitor.lockedUntil, null);

  const customMonitor = new Monitor({
    name: 'HEAD Monitor',
    url: 'http://localhost:3000/ping',
    method: 'HEAD',
    intervalSec: 300,
    state: 'up',
    isActive: false,
  });
  await assertValid(customMonitor, 'Monitor with valid custom values');
  passed.push('Monitor valid documents and defaults pass validation');

  // 4. Monitor model: invalid documents
  await assertValidationError(new Monitor({}), ['name', 'url'], 'Monitor missing name and url');
  await assertValidationError(
    new Monitor({ name: 'Bad URL', url: 'ftp://example.com' }),
    ['url'],
    'Monitor with non-http URL',
  );
  await assertValidationError(
    new Monitor({
      name: 'Invalid Enums',
      url: 'https://example.com',
      method: 'POST',
      intervalSec: 45,
      state: 'degraded',
    }),
    ['method', 'intervalSec', 'state'],
    'Monitor with invalid enum values',
  );
  await assertValidationError(
    new Monitor({
      name: 'Invalid Numbers',
      url: 'https://example.com',
      timeoutMs: 0,
      expectedStatus: 999,
      failureThreshold: 0,
      recoveryThreshold: 0,
    }),
    ['timeoutMs', 'expectedStatus', 'failureThreshold', 'recoveryThreshold'],
    'Monitor with out-of-range numbers',
  );
  passed.push('Monitor required fields, URL, enum, and range validations fail as expected');

  // 5. Monitor indexes and timestamps
  assert.strictEqual(Monitor.schema.options.timestamps, true, 'Monitor should enable timestamps');
  const monitorDueIndex = findIndex(Monitor.schema, { isActive: 1, nextCheckAt: 1, lockedUntil: 1 });
  assert.ok(monitorDueIndex, 'Monitor missing active/nextCheckAt/lockedUntil compound index');
  passed.push('Monitor timestamps and due-check index verified');

  // 6. Check model: valid documents (including null and every allowed error)
  const monitorId = new mongoose.Types.ObjectId();
  const okCheck = new Check({
    monitorId,
    checkedAt: new Date(),
    ok: true,
    statusCode: 200,
    latencyMs: 123,
  });
  await assertValid(okCheck, 'Valid passing Check');
  assert.strictEqual(okCheck.error, null);

  for (const errorCode of ['timeout', 'dns', 'connection', 'status_mismatch', 'blocked']) {
    const failedCheck = new Check({
      monitorId,
      checkedAt: new Date(),
      ok: false,
      statusCode: errorCode === 'status_mismatch' ? 500 : null,
      latencyMs: 50,
      error: errorCode,
    });
    await assertValid(failedCheck, `Valid failed Check with error=${errorCode}`);
  }
  passed.push('Check valid documents (including nullable and enum errors) pass validation');

  // 7. Check model: invalid documents
  await assertValidationError(new Check({}), ['monitorId', 'checkedAt', 'ok'], 'Check missing required fields');
  await assertValidationError(
    new Check({
      monitorId,
      checkedAt: new Date(),
      ok: false,
      error: 'unknown_error',
    }),
    ['error'],
    'Check with invalid error enum',
  );
  passed.push('Check required fields and error enum validations fail as expected');

  // 8. Check indexes (history + 30-day TTL)
  const checkHistoryIndex = findIndex(Check.schema, { monitorId: 1, checkedAt: -1 });
  assert.ok(checkHistoryIndex, 'Check missing { monitorId: 1, checkedAt: -1 } index');
  const checkTtlIndex = findIndex(Check.schema, { checkedAt: 1 });
  assert.ok(checkTtlIndex, 'Check missing TTL index on checkedAt');
  assert.strictEqual(
    checkTtlIndex[1].expireAfterSeconds,
    30 * 24 * 60 * 60,
    'Check TTL index expireAfterSeconds must be 30 days (2592000)',
  );
  passed.push('Check compound history index and 30-day TTL index verified');

  // 9. Incident model: valid documents & defaults
  const openIncident = new Incident({
    monitorId,
    startedAt: new Date(),
    lastError: 'timeout',
    notes: 'Investigating spike',
  });
  await assertValid(openIncident, 'Valid open Incident');
  assert.strictEqual(openIncident.status, 'open');
  assert.strictEqual(openIncident.resolvedAt, null);
  assert.strictEqual(openIncident.durationMs, null);
  assert.strictEqual(openIncident.acknowledgedAt, null);

  const resolvedIncident = new Incident({
    monitorId,
    status: 'resolved',
    startedAt: new Date(Date.now() - 60000),
    resolvedAt: new Date(),
    durationMs: 60000,
    lastError: 'status_mismatch',
  });
  await assertValid(resolvedIncident, 'Valid resolved Incident');
  passed.push('Incident valid documents and defaults pass validation');

  // 10. Incident model: invalid documents
  await assertValidationError(
    new Incident({}),
    ['monitorId', 'startedAt'],
    'Incident missing required fields',
  );
  await assertValidationError(
    new Incident({
      monitorId,
      startedAt: new Date(),
      status: 'investigating',
    }),
    ['status'],
    'Incident with invalid status enum',
  );
  passed.push('Incident required fields and status enum validations fail as expected');

  // 11. Incident indexes and timestamps
  assert.strictEqual(Incident.schema.options.timestamps, true, 'Incident should enable timestamps');
  const incidentUniqueIndex = findIndex(Incident.schema, { monitorId: 1 });
  assert.ok(incidentUniqueIndex, 'Incident missing partial unique index on monitorId');
  assert.strictEqual(incidentUniqueIndex[1].unique, true, 'Incident index must be unique');
  assert.deepStrictEqual(
    incidentUniqueIndex[1].partialFilterExpression,
    { status: 'open' },
    'Incident unique index must filter on { status: "open" }',
  );
  passed.push('Incident timestamps and partial unique open-incident index verified');

  console.log('Offline schema verification passed:');
  for (const item of passed) {
    console.log(`  [PASS] ${item}`);
  }
}

run().catch((err) => {
  console.error('Offline schema verification FAILED:', err);
  process.exit(1);
});
