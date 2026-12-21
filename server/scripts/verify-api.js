const assert = require('assert');
const path = require('path');
const http = require('http');
const dotenv = require('dotenv');
const mongoose = require('mongoose');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const app = require('../src/app');
const { connectDB, disconnectDB } = require('../src/config/db');
const Monitor = require('../src/models/Monitor');
const Check = require('../src/models/Check');
const Incident = require('../src/models/Incident');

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
    if (payload) {
      req.write(payload);
    }
    req.end();
  });
}

async function run() {
  const passed = [];
  let server;
  let testMonitorId = null;

  try {
    await connectDB();
    server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    const { port } = server.address();

    // Baseline stats before creating test data
    const baselineRes = await requestJson(port, 'GET', '/api/dashboard/stats');
    assert.strictEqual(baselineRes.status, 200);
    const baseline = baselineRes.body.data;

    // 1. Create a valid monitor
    const createRes = await requestJson(port, 'POST', '/api/monitors', {
      name: 'PulseWatch Phase3 Smoke Test',
      url: 'https://example.com/health',
      method: 'GET',
      intervalSec: 60,
      timeoutMs: 5000,
      expectedStatus: 200,
      failureThreshold: 3,
      recoveryThreshold: 2,
      isActive: true,
    });
    assert.strictEqual(createRes.status, 201, `Expected 201, got ${createRes.status}`);
    assert.strictEqual(createRes.body.data.state, 'unknown');
    testMonitorId = createRes.body.data._id;
    passed.push('POST /api/monitors creates a valid monitor (201)');

    // 2. Reject invalid URLs (bad protocol, localhost, private IP)
    for (const badUrl of [
      'ftp://example.com',
      'http://localhost:3000',
      'http://127.0.0.1/admin',
      'http://192.168.1.10',
      'not-a-url',
    ]) {
      const badUrlRes = await requestJson(port, 'POST', '/api/monitors', {
        name: 'Bad URL Test',
        url: badUrl,
      });
      assert.strictEqual(badUrlRes.status, 400, `Expected 400 for URL ${badUrl}`);
      assert.strictEqual(badUrlRes.body.error.status, 400);
    }
    passed.push('POST /api/monitors rejects invalid/localhost/private URLs (400)');

    // 3. Reject invalid configuration values & unsupported fields
    const badCfgRes = await requestJson(port, 'POST', '/api/monitors', {
      name: '',
      url: 'https://example.com',
      method: 'POST',
      intervalSec: 45,
      timeoutMs: 50,
      expectedStatus: 999,
      failureThreshold: 0,
      recoveryThreshold: 99,
      isActive: 'yes',
      unknownField: true,
    });
    assert.strictEqual(badCfgRes.status, 400);
    assert.ok(Array.isArray(badCfgRes.body.error.details) && badCfgRes.body.error.details.length >= 6);
    passed.push('POST /api/monitors rejects invalid configuration and unsupported fields (400)');

    // 4. List monitors
    const listRes = await requestJson(port, 'GET', '/api/monitors');
    assert.strictEqual(listRes.status, 200);
    assert.ok(listRes.body.data.some((m) => m._id === testMonitorId));
    passed.push('GET /api/monitors lists created monitor (200)');

    // 5. Retrieve monitor by ID
    const getRes = await requestJson(port, 'GET', `/api/monitors/${testMonitorId}`);
    assert.strictEqual(getRes.status, 200);
    assert.strictEqual(getRes.body.data._id, testMonitorId);
    passed.push('GET /api/monitors/:id returns monitor details (200)');

    // 6. Update monitor (valid partial PATCH + reject unsupported field)
    const patchRes = await requestJson(port, 'PATCH', `/api/monitors/${testMonitorId}`, {
      name: 'PulseWatch Phase3 Smoke Test Updated',
      intervalSec: 300,
      isActive: false,
    });
    assert.strictEqual(patchRes.status, 200);
    assert.strictEqual(patchRes.body.data.name, 'PulseWatch Phase3 Smoke Test Updated');
    assert.strictEqual(patchRes.body.data.intervalSec, 300);
    assert.strictEqual(patchRes.body.data.isActive, false);

    const badPatchRes = await requestJson(port, 'PATCH', `/api/monitors/${testMonitorId}`, {
      state: 'up',
    });
    assert.strictEqual(badPatchRes.status, 400);
    passed.push('PATCH /api/monitors/:id updates valid fields (200) and rejects unsupported fields (400)');

    // 7. Return 404 for nonexistent monitor & 400 for invalid ObjectId
    const nonexistentId = new mongoose.Types.ObjectId().toString();
    const notFoundRes = await requestJson(port, 'GET', `/api/monitors/${nonexistentId}`);
    assert.strictEqual(notFoundRes.status, 404);
    const invalidIdRes = await requestJson(port, 'GET', '/api/monitors/not-an-object-id');
    assert.strictEqual(invalidIdRes.status, 400);
    passed.push('GET /api/monitors/:id returns 404 for missing and 400 for invalid ID');

    // 8. Retrieve checks for monitor with no check history
    const emptyChecksRes = await requestJson(port, 'GET', `/api/monitors/${testMonitorId}/checks`);
    assert.strictEqual(emptyChecksRes.status, 200);
    assert.deepStrictEqual(emptyChecksRes.body.data, []);
    const missingChecksRes = await requestJson(port, 'GET', `/api/monitors/${nonexistentId}/checks`);
    assert.strictEqual(missingChecksRes.status, 404);
    passed.push('GET /api/monitors/:id/checks returns [] for empty history (200) and 404 for missing monitor');

    // 9. Attach a temporary Check and open Incident solely to this test monitor
    await Check.create({
      monitorId: testMonitorId,
      checkedAt: new Date(),
      ok: false,
      statusCode: 503,
      latencyMs: 120,
      error: 'status_mismatch',
    });
    await Incident.create({
      monitorId: testMonitorId,
      status: 'open',
      startedAt: new Date(),
      lastError: 'status_mismatch',
    });

    const checksWithDataRes = await requestJson(port, 'GET', `/api/monitors/${testMonitorId}/checks`);
    assert.strictEqual(checksWithDataRes.status, 200);
    assert.strictEqual(checksWithDataRes.body.data.length, 1);

    const allIncidentsRes = await requestJson(port, 'GET', '/api/incidents');
    assert.strictEqual(allIncidentsRes.status, 200);
    const testIncident = allIncidentsRes.body.data.find(
      (i) => i.monitorId && i.monitorId._id === testMonitorId,
    );
    assert.ok(testIncident, 'Expected test incident in GET /api/incidents');
    assert.strictEqual(testIncident.monitorId.name, 'PulseWatch Phase3 Smoke Test Updated');

    const openIncidentsRes = await requestJson(port, 'GET', '/api/incidents?status=open');
    assert.strictEqual(openIncidentsRes.status, 200);
    assert.ok(
      openIncidentsRes.body.data.some((i) => i.monitorId && i.monitorId._id === testMonitorId),
    );

    const resolvedIncidentsRes = await requestJson(port, 'GET', '/api/incidents?status=resolved');
    assert.strictEqual(resolvedIncidentsRes.status, 200);
    assert.ok(
      !resolvedIncidentsRes.body.data.some((i) => i.monitorId && i.monitorId._id === testMonitorId),
    );

    const badIncidentFilterRes = await requestJson(port, 'GET', '/api/incidents?status=invalid');
    assert.strictEqual(badIncidentFilterRes.status, 400);
    passed.push('GET /api/incidents supports no filter, open/resolved filters, populated monitor info, and rejects invalid status');

    // 10. Verify dashboard stats reflect the added monitor (state=unknown) and open incident
    const statsRes = await requestJson(port, 'GET', '/api/dashboard/stats');
    assert.strictEqual(statsRes.status, 200);
    assert.strictEqual(statsRes.body.data.totalMonitors, baseline.totalMonitors + 1);
    assert.strictEqual(statsRes.body.data.unknownMonitors, baseline.unknownMonitors + 1);
    assert.strictEqual(statsRes.body.data.upMonitors, baseline.upMonitors);
    assert.strictEqual(statsRes.body.data.downMonitors, baseline.downMonitors);
    assert.strictEqual(statsRes.body.data.openIncidents, baseline.openIncidents + 1);
    passed.push('GET /api/dashboard/stats returns accurate counts');

    // 11. Delete monitor and verify associated Check and Incident are removed
    const deleteRes = await requestJson(port, 'DELETE', `/api/monitors/${testMonitorId}`);
    assert.strictEqual(deleteRes.status, 200);
    assert.strictEqual(deleteRes.body.data.deletedChecks, 1);
    assert.strictEqual(deleteRes.body.data.deletedIncidents, 1);

    const [remainingMonitor, remainingChecks, remainingIncidents] = await Promise.all([
      Monitor.countDocuments({ _id: testMonitorId }),
      Check.countDocuments({ monitorId: testMonitorId }),
      Incident.countDocuments({ monitorId: testMonitorId }),
    ]);
    assert.strictEqual(remainingMonitor, 0);
    assert.strictEqual(remainingChecks, 0);
    assert.strictEqual(remainingIncidents, 0);
    testMonitorId = null;
    passed.push('DELETE /api/monitors/:id removes monitor and cascades to Check and Incident records');

    console.log('Phase 3 live API verification passed:');
    for (const item of passed) {
      console.log(`  [PASS] ${item}`);
    }
  } finally {
    if (testMonitorId) {
      await Promise.allSettled([
        Check.deleteMany({ monitorId: testMonitorId }),
        Incident.deleteMany({ monitorId: testMonitorId }),
        Monitor.findByIdAndDelete(testMonitorId),
      ]);
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await disconnectDB();
  }
}

run().catch((err) => {
  console.error('Phase 3 live API verification FAILED:', err);
  process.exit(1);
});
