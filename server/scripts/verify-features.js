const assert = require('assert');
const http = require('http');
const path = require('path');
const dotenv = require('dotenv');
const mongoose = require('mongoose');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const app = require('../src/app');
const { connectDB, disconnectDB } = require('../src/config/db');
const Monitor = require('../src/models/Monitor');
const Check = require('../src/models/Check');
const Incident = require('../src/models/Incident');
const checkProcessor = require('../src/services/checkProcessor');

function requestJson(port, method, route, body) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : JSON.stringify(body);
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: route,
        method,
        headers: payload
          ? {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(payload),
            }
          : {},
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          let parsed = null;
          try {
            parsed = raw ? JSON.parse(raw) : null;
          } catch {
            parsed = raw;
          }
          resolve({ status: res.statusCode, body: parsed });
        });
      },
    );

    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function run() {
  const passed = [];
  const createdMonitorIds = [];
  let server;

  try {
    await connectDB();
    server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    const { port } = server.address();

    // --- FEATURE 1: 24-hour uptime tests ---
    const uptimeMonitor = await Monitor.create({
      name: 'PulseWatch Uptime Test',
      url: 'https://example.com',
      method: 'GET',
      intervalSec: 60,
      isActive: false,
    });
    createdMonitorIds.push(uptimeMonitor._id);
    const uid = uptimeMonitor._id.toString();

    // 1. No checks -> null
    let res = await requestJson(port, 'GET', `/api/monitors/${uid}/uptime`);
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.body.data, {
      period: '24h',
      uptimePercentage: null,
      totalChecks: 0,
      successfulChecks: 0,
      failedChecks: 0,
    });
    passed.push('Uptime with no checks returns null percentage');

    // 2. All successful checks -> 100%
    const now = Date.now();
    await Check.insertMany([
      { monitorId: uptimeMonitor._id, checkedAt: new Date(now - 10 * 60 * 1000), ok: true, statusCode: 200, latencyMs: 50 },
      { monitorId: uptimeMonitor._id, checkedAt: new Date(now - 5 * 60 * 1000), ok: true, statusCode: 200, latencyMs: 45 },
    ]);
    res = await requestJson(port, 'GET', `/api/monitors/${uid}/uptime`);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.data.uptimePercentage, 100);
    assert.strictEqual(res.body.data.totalChecks, 2);
    assert.strictEqual(res.body.data.successfulChecks, 2);
    assert.strictEqual(res.body.data.failedChecks, 0);
    passed.push('Uptime with all successful checks returns 100%');

    // 3 & 4. Mixed checks (>50 records in 24h) + checks older than 24h excluded
    const bulkChecks = [];
    // Add 58 more recent checks: 57 ok, 1 failed -> total 60 recent (59 ok, 1 failed = 98.3%)
    for (let i = 0; i < 57; i += 1) {
      bulkChecks.push({
        monitorId: uptimeMonitor._id,
        checkedAt: new Date(now - (20 + i) * 60 * 1000),
        ok: true,
        statusCode: 200,
        latencyMs: 60,
      });
    }
    bulkChecks.push({
      monitorId: uptimeMonitor._id,
      checkedAt: new Date(now - 120 * 60 * 1000),
      ok: false,
      statusCode: 500,
      latencyMs: 120,
      error: 'status_mismatch',
    });
    // Add 3 failed checks older than 24h (must be excluded)
    for (let i = 0; i < 3; i += 1) {
      bulkChecks.push({
        monitorId: uptimeMonitor._id,
        checkedAt: new Date(now - (25 + i) * 60 * 60 * 1000),
        ok: false,
        statusCode: null,
        latencyMs: 5000,
        error: 'timeout',
      });
    }
    await Check.insertMany(bulkChecks);

    res = await requestJson(port, 'GET', `/api/monitors/${uid}/uptime`);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.data.totalChecks, 60);
    assert.strictEqual(res.body.data.successfulChecks, 59);
    assert.strictEqual(res.body.data.failedChecks, 1);
    assert.strictEqual(res.body.data.uptimePercentage, 98.3);
    passed.push('Uptime aggregates >50 checks accurately (98.3%) and excludes checks >24h old');

    // 5. Invalid and nonexistent IDs
    const badIdRes = await requestJson(port, 'GET', '/api/monitors/invalid-id/uptime');
    assert.strictEqual(badIdRes.status, 400);
    const missingId = new mongoose.Types.ObjectId().toString();
    const missingRes = await requestJson(port, 'GET', `/api/monitors/${missingId}/uptime`);
    assert.strictEqual(missingRes.status, 404);
    passed.push('Uptime returns 400 for invalid ID and 404 for nonexistent monitor');

    // --- FEATURE 2: Manual Run Check Now tests ---
    // 1. Inactive monitor rejected with 409
    res = await requestJson(port, 'POST', `/api/monitors/${uid}/check-now`);
    assert.strictEqual(res.status, 409);
    assert.match(res.body.error.message, /inactive/i);
    passed.push('Manual check rejects inactive monitor with HTTP 409');

    // 2. Real successful manual check persists Check and updates monitor
    const liveMonitor = await Monitor.create({
      name: 'PulseWatch Manual Check Test',
      url: 'https://example.com',
      method: 'GET',
      intervalSec: 60,
      expectedStatus: 200,
      failureThreshold: 2,
      recoveryThreshold: 2,
      isActive: true,
    });
    createdMonitorIds.push(liveMonitor._id);
    const lid = liveMonitor._id.toString();

    res = await requestJson(port, 'POST', `/api/monitors/${lid}/check-now`);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.data.check.ok, true);
    assert.strictEqual(res.body.data.check.statusCode, 200);
    assert.strictEqual(typeof res.body.data.check.latencyMs, 'number');
    assert.strictEqual(res.body.data.monitorState, 'up');

    let refreshed = await Monitor.findById(lid);
    assert.strictEqual(refreshed.lockedUntil, null);
    assert.strictEqual(refreshed.state, 'up');
    assert.strictEqual(refreshed.consecutiveSuccesses, 1);
    passed.push('Successful manual check persists Check, sets state=up, and releases lock');

    // 3. Failed endpoint check returns HTTP 200 with ok=false, uses failureThreshold & opens incident
    await Monitor.findByIdAndUpdate(lid, { $set: { expectedStatus: 201 } });

    // Failure 1 -> stays up
    res = await requestJson(port, 'POST', `/api/monitors/${lid}/check-now`);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.data.check.ok, false);
    assert.strictEqual(res.body.data.check.statusCode, 200);
    assert.strictEqual(res.body.data.check.error, 'status_mismatch');
    assert.strictEqual(res.body.data.monitorState, 'up');

    // Failure 2 -> reaches failureThreshold (2), transitions to down & opens incident
    res = await requestJson(port, 'POST', `/api/monitors/${lid}/check-now`);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.data.check.ok, false);
    assert.strictEqual(res.body.data.monitorState, 'down');
    assert.strictEqual(res.body.data.incidentAction, 'open');

    const openCount = await Incident.countDocuments({ monitorId: lid, status: 'open' });
    assert.strictEqual(openCount, 1);
    passed.push('Failed manual checks persist failure result, honor failureThreshold, and open incident');

    // 4. Recovery via manual checks resolves the incident
    await Monitor.findByIdAndUpdate(lid, { $set: { expectedStatus: 200 } });
    res = await requestJson(port, 'POST', `/api/monitors/${lid}/check-now`);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.data.monitorState, 'down'); // 1 of 2 successes

    res = await requestJson(port, 'POST', `/api/monitors/${lid}/check-now`);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.data.monitorState, 'up'); // 2 of 2 successes
    assert.strictEqual(res.body.data.incidentAction, 'resolve');

    const resolvedIncidents = await Incident.find({ monitorId: lid, status: 'resolved' });
    assert.strictEqual(resolvedIncidents.length, 1);
    assert.ok(typeof resolvedIncidents[0].durationMs === 'number');
    passed.push('Recovery manual checks honor recoveryThreshold and resolve incident');

    // 5. Concurrent lock prevents duplicate check (HTTP 409)
    await Monitor.findByIdAndUpdate(lid, {
      $set: { lockedUntil: new Date(Date.now() + 60000) },
    });
    const beforeCount = await Check.countDocuments({ monitorId: lid });
    res = await requestJson(port, 'POST', `/api/monitors/${lid}/check-now`);
    assert.strictEqual(res.status, 409);
    assert.match(res.body.error.message, /already in progress/i);
    const afterCount = await Check.countDocuments({ monitorId: lid });
    assert.strictEqual(afterCount, beforeCount);
    passed.push('Locked monitor rejects concurrent check-now with HTTP 409 without duplicate check');

    // 6. Real concurrent check-now requests allow only one through (other gets 409)
    await Monitor.findByIdAndUpdate(lid, { $set: { lockedUntil: null } });
    const countBeforeRace = await Check.countDocuments({ monitorId: lid });
    const [raceA, raceB] = await Promise.all([
      requestJson(port, 'POST', `/api/monitors/${lid}/check-now`),
      requestJson(port, 'POST', `/api/monitors/${lid}/check-now`),
    ]);
    const raceStatuses = [raceA.status, raceB.status].sort();
    assert.deepStrictEqual(raceStatuses, [200, 409], `Expected [200, 409], got ${raceStatuses}`);
    const countAfterRace = await Check.countDocuments({ monitorId: lid });
    assert.strictEqual(countAfterRace, countBeforeRace + 1);
    passed.push('Concurrent manual check requests allow exactly one (200) and reject the other (409)');

    // 7. Lock is released even if processMonitorCheck throws an exception
    await Monitor.findByIdAndUpdate(lid, { $set: { lockedUntil: null } });
    const origProcess = checkProcessor.processMonitorCheck;
    checkProcessor.processMonitorCheck = async () => {
      throw new Error('Simulated crash');
    };
    try {
      const crashRes = await requestJson(port, 'POST', `/api/monitors/${lid}/check-now`);
      assert.strictEqual(crashRes.status, 500);
      refreshed = await Monitor.findById(lid);
      assert.strictEqual(refreshed.lockedUntil, null, 'Expected lock to be released after exception');
    } finally {
      checkProcessor.processMonitorCheck = origProcess;
    }
    passed.push('Lock is released cleanly when check processing throws an exception');

    // 8. Nonexistent and invalid ID on check-now
    const badCheckId = await requestJson(port, 'POST', '/api/monitors/invalid-id/check-now');
    assert.strictEqual(badCheckId.status, 400);
    const missingCheckId = await requestJson(port, 'POST', `/api/monitors/${missingId}/check-now`);
    assert.strictEqual(missingCheckId.status, 404);
    passed.push('Manual check returns 400 for invalid ID and 404 for nonexistent monitor');

    console.log('Feature verification passed:');
    for (const item of passed) {
      console.log(`  [PASS] ${item}`);
    }
  } finally {
    if (createdMonitorIds.length > 0) {
      await Promise.allSettled([
        Check.deleteMany({ monitorId: { $in: createdMonitorIds } }),
        Incident.deleteMany({ monitorId: { $in: createdMonitorIds } }),
        Monitor.deleteMany({ _id: { $in: createdMonitorIds } }),
      ]);
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await disconnectDB();
  }
}

run().catch((err) => {
  console.error('Feature verification FAILED:', err);
  process.exit(1);
});
