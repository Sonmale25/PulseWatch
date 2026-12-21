const assert = require('assert');
const { EventEmitter } = require('events');
const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const { connectDB, disconnectDB } = require('../src/config/db');
const Monitor = require('../src/models/Monitor');
const Check = require('../src/models/Check');
const Incident = require('../src/models/Incident');
const { isNonPublicIp, resolveAndValidateHost } = require('../src/utils/urlSafety');
const { performHttpCheck } = require('../src/services/httpChecker');
const { evaluateTransition } = require('../src/core/stateTransition');
const { processMonitorCheck } = require('../src/services/checkProcessor');
const { createScheduler } = require('../src/worker/scheduler');

function makeFakeTransport(handler) {
  const calls = [];
  return {
    calls,
    request(options, onResponse) {
      calls.push(options);
      const req = new EventEmitter();
      req.destroyed = false;
      req.end = () => handler(req, options, onResponse);
      req.destroy = (err) => {
        req.destroyed = true;
        if (err) {
          process.nextTick(() => req.emit('error', err));
        }
      };
      return req;
    },
  };
}

function makeFakeResponse(statusCode) {
  const res = new EventEmitter();
  res.statusCode = statusCode;
  res.resume = () => {};
  return res;
}

const publicDns = async () => [{ address: '93.184.216.34', family: 4 }];

async function runUnitTests(passed) {
  // 1. Successful HTTP check + latency + DNS pinning
  let tick = 1000;
  const fakeClock = () => tick;
  const okHttps = makeFakeTransport((_req, options, onResponse) => {
    // Confirm lookup pins to the validated public IP
    options.lookup('example.com', {}, (err, addr, family) => {
      assert.strictEqual(err, null);
      assert.strictEqual(addr, '93.184.216.34');
      assert.strictEqual(family, 4);
    });
    tick = 1145;
    onResponse(makeFakeResponse(200));
  });

  const okResult = await performHttpCheck(
    { url: 'https://example.com/health', method: 'HEAD', timeoutMs: 2000, expectedStatus: 200 },
    { dnsLookup: publicDns, httpsModule: okHttps, now: fakeClock },
  );
  assert.strictEqual(okResult.ok, true);
  assert.strictEqual(okResult.statusCode, 200);
  assert.strictEqual(okResult.latencyMs, 145);
  assert.strictEqual(okResult.error, null);
  assert.strictEqual(okHttps.calls[0].method, 'HEAD');
  assert.strictEqual(okHttps.calls[0].servername, 'example.com');
  assert.strictEqual(okHttps.calls[0].agent, false);
  passed.push('Successful HTTP check with HEAD, latency measurement, and IP pinning');

  // 2. Unexpected HTTP status (including 302 redirect not followed)
  const redirectHttp = makeFakeTransport((_req, _opts, onResponse) => {
    onResponse(makeFakeResponse(302));
  });
  const redirectResult = await performHttpCheck(
    { url: 'http://example.com', method: 'GET', timeoutMs: 2000, expectedStatus: 200 },
    { dnsLookup: publicDns, httpModule: redirectHttp },
  );
  assert.strictEqual(redirectResult.ok, false);
  assert.strictEqual(redirectResult.statusCode, 302);
  assert.strictEqual(redirectResult.error, 'status_mismatch');
  passed.push('Unexpected HTTP status and redirects treated as status_mismatch (no redirect follow)');

  // 3. Timeout and connection failures
  const slowHttp = makeFakeTransport(() => {
    // Never responds; triggers timeout
  });
  const timeoutResult = await performHttpCheck(
    { url: 'http://example.com', method: 'GET', timeoutMs: 40, expectedStatus: 200 },
    { dnsLookup: publicDns, httpModule: slowHttp },
  );
  assert.strictEqual(timeoutResult.ok, false);
  assert.strictEqual(timeoutResult.statusCode, null);
  assert.strictEqual(timeoutResult.error, 'timeout');

  const refusedHttp = makeFakeTransport((req) => {
    process.nextTick(() => req.emit('error', Object.assign(new Error('ECONNREFUSED'), { code: 'ECONNREFUSED' })));
  });
  const connResult = await performHttpCheck(
    { url: 'http://example.com', method: 'GET', timeoutMs: 2000, expectedStatus: 200 },
    { dnsLookup: publicDns, httpModule: refusedHttp },
  );
  assert.strictEqual(connResult.ok, false);
  assert.strictEqual(connResult.error, 'connection');

  const dnsFailResult = await performHttpCheck(
    { url: 'http://nonexistent.invalid', method: 'GET', timeoutMs: 2000, expectedStatus: 200 },
    { dnsLookup: async () => { throw new Error('ENOTFOUND'); } },
  );
  assert.strictEqual(dnsFailResult.ok, false);
  assert.strictEqual(dnsFailResult.error, 'dns');
  passed.push('Timeout, connection error, and DNS failure classified correctly');

  // 4. SSRF protection: invalid/private/loopback/link-local/multicast/mixed DNS rejected
  for (const ip of [
    '127.0.0.1',
    '10.0.0.5',
    '172.16.0.1',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '224.0.0.1',
    '0.0.0.0',
    '::1',
    'fe80::1',
    'fc00::1',
    'fd12:3456::1',
    'ff02::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:0001',
  ]) {
    assert.strictEqual(isNonPublicIp(ip), true, `Expected non-public IP to be blocked: ${ip}`);
  }
  assert.strictEqual(isNonPublicIp('93.184.216.34'), false);

  const neverCalledHttp = makeFakeTransport(() => {
    throw new Error('Outbound request must not be made for blocked hosts');
  });
  const blockedLocal = await performHttpCheck(
    { url: 'http://localhost:5000/health', method: 'GET', timeoutMs: 1000, expectedStatus: 200 },
    { dnsLookup: publicDns, httpModule: neverCalledHttp },
  );
  assert.strictEqual(blockedLocal.ok, false);
  assert.strictEqual(blockedLocal.error, 'blocked');

  const mixedDns = await resolveAndValidateHost('https://evil.example', async () => [
    { address: '93.184.216.34', family: 4 },
    { address: '169.254.169.254', family: 4 },
  ]);
  assert.strictEqual(mixedDns.ok, false);
  assert.strictEqual(mixedDns.error, 'blocked');
  assert.strictEqual(neverCalledHttp.calls.length, 0);
  passed.push('Invalid/private/loopback/link-local/multicast and mixed DNS targets rejected');

  // 5 & 6. State-transition logic (failureThreshold & recoveryThreshold)
  const baseTime = new Date('2026-01-01T00:00:00.000Z');
  let state = {
    state: 'unknown',
    consecutiveFailures: 0,
    consecutiveSuccesses: 0,
    streakStartedAt: null,
    failureThreshold: 3,
    recoveryThreshold: 2,
    intervalSec: 60,
  };

  // Failure 1 & 2 stay unknown
  let t = evaluateTransition(state, { checkedAt: baseTime, ok: false, error: 'timeout' });
  assert.strictEqual(t.nextState, 'unknown');
  assert.strictEqual(t.incidentAction, null);
  assert.strictEqual(t.updates.consecutiveFailures, 1);
  state = { ...state, ...t.updates };

  t = evaluateTransition(state, { checkedAt: new Date(baseTime.getTime() + 60000), ok: false, error: 'timeout' });
  assert.strictEqual(t.nextState, 'unknown');
  assert.strictEqual(t.incidentAction, null);
  assert.strictEqual(t.updates.consecutiveFailures, 2);
  state = { ...state, ...t.updates };

  // Failure 3 transitions unknown -> down and opens incident
  t = evaluateTransition(state, { checkedAt: new Date(baseTime.getTime() + 120000), ok: false, error: 'connection' });
  assert.strictEqual(t.nextState, 'down');
  assert.strictEqual(t.incidentAction, 'open');
  assert.strictEqual(t.updates.consecutiveFailures, 3);
  state = { ...state, ...t.updates };

  // Further failure while down keeps down and does not open duplicate incident
  t = evaluateTransition(state, { checkedAt: new Date(baseTime.getTime() + 180000), ok: false, error: 'connection' });
  assert.strictEqual(t.nextState, 'down');
  assert.strictEqual(t.incidentAction, null);
  state = { ...state, ...t.updates };

  // Success 1 while down stays down (recoveryThreshold = 2)
  t = evaluateTransition(state, { checkedAt: new Date(baseTime.getTime() + 240000), ok: true, error: null });
  assert.strictEqual(t.nextState, 'down');
  assert.strictEqual(t.incidentAction, null);
  assert.strictEqual(t.updates.consecutiveFailures, 0);
  assert.strictEqual(t.updates.consecutiveSuccesses, 1);
  state = { ...state, ...t.updates };

  // Success 2 transitions down -> up and resolves incident
  t = evaluateTransition(state, { checkedAt: new Date(baseTime.getTime() + 300000), ok: true, error: null });
  assert.strictEqual(t.nextState, 'up');
  assert.strictEqual(t.incidentAction, 'resolve');
  assert.strictEqual(t.updates.consecutiveSuccesses, 2);
  passed.push('Failure threshold (3) and recovery threshold (2) transitions verified');
}

async function runIntegrationTests(passed) {
  let activeMonitorId = null;
  let inactiveMonitorId = null;

  try {
    await connectDB();

    const now = new Date();
    const activeMonitor = await Monitor.create({
      name: 'PulseWatch Phase4 Active Test',
      url: 'https://example.com/health',
      method: 'GET',
      intervalSec: 60,
      failureThreshold: 2,
      recoveryThreshold: 2,
      isActive: true,
      nextCheckAt: new Date(now.getTime() - 1000),
    });
    activeMonitorId = activeMonitor._id;

    const inactiveMonitor = await Monitor.create({
      name: 'PulseWatch Phase4 Inactive Test',
      url: 'https://example.com/inactive',
      method: 'GET',
      intervalSec: 60,
      isActive: false,
      nextCheckAt: new Date(now.getTime() - 1000),
    });
    inactiveMonitorId = inactiveMonitor._id;

    // Mock check function so DB persistence, incidents, and scheduler are deterministic
    const t0 = new Date('2026-01-01T12:00:00.000Z');
    const resultsQueue = [
      { checkedAt: t0, ok: false, statusCode: 500, latencyMs: 110, error: 'status_mismatch' },
      { checkedAt: new Date(t0.getTime() + 60000), ok: false, statusCode: null, latencyMs: 5000, error: 'timeout' },
      { checkedAt: new Date(t0.getTime() + 120000), ok: false, statusCode: 503, latencyMs: 90, error: 'status_mismatch' },
      { checkedAt: new Date(t0.getTime() + 180000), ok: true, statusCode: 200, latencyMs: 42, error: null },
      { checkedAt: new Date(t0.getTime() + 240000), ok: true, statusCode: 200, latencyMs: 38, error: null },
    ];
    let step = 0;

    // 7, 8, 9. Check persistence, incident creation, duplicate prevention, and resolution
    let current = await Monitor.findById(activeMonitorId);
    for (let i = 0; i < 3; i += 1) {
      const outcome = await processMonitorCheck(current, {
        checkFn: async () => resultsQueue[step++],
      });
      current = outcome.monitor;
    }

    assert.strictEqual(current.state, 'down');
    let openIncidents = await Incident.find({ monitorId: activeMonitorId, status: 'open' });
    assert.strictEqual(openIncidents.length, 1, 'Expected exactly 1 open incident');
    assert.strictEqual(openIncidents[0].lastError, 'status_mismatch');

    const persistedChecks = await Check.find({ monitorId: activeMonitorId }).sort({ checkedAt: 1 });
    assert.strictEqual(persistedChecks.length, 3);
    assert.strictEqual(persistedChecks[0].latencyMs, 110);
    assert.strictEqual(persistedChecks[1].error, 'timeout');
    passed.push('Check documents persisted and single open incident created on down transition');

    // Verify duplicate open incident cannot be created even if called directly
    await assert.rejects(
      () => Incident.create({
        monitorId: activeMonitorId,
        status: 'open',
        startedAt: new Date(),
        lastError: 'timeout',
      }),
      (err) => err && err.code === 11000,
    );
    passed.push('Partial unique index prevents duplicate open incidents');

    // Recover with 2 consecutive successes
    for (let i = 0; i < 2; i += 1) {
      const outcome = await processMonitorCheck(current, {
        checkFn: async () => resultsQueue[step++],
      });
      current = outcome.monitor;
    }

    assert.strictEqual(current.state, 'up');
    openIncidents = await Incident.find({ monitorId: activeMonitorId, status: 'open' });
    assert.strictEqual(openIncidents.length, 0);
    const resolvedIncidents = await Incident.find({ monitorId: activeMonitorId, status: 'resolved' });
    assert.strictEqual(resolvedIncidents.length, 1);
    assert.strictEqual(resolvedIncidents[0].durationMs, 180000);
    assert.ok(resolvedIncidents[0].resolvedAt instanceof Date);
    passed.push('Incident resolved with accurate resolvedAt and durationMs on recovery');

    // 10 & 11. Scheduler skips inactive monitors, processes due active monitor, and shuts down cleanly
    await Monitor.findByIdAndUpdate(activeMonitorId, {
      $set: { nextCheckAt: new Date(Date.now() - 1000), lockedUntil: null },
    });

    const processedIds = [];
    const scheduler = createScheduler({
      pollIntervalMs: 60000,
      logger: { log() {}, error() {} },
      processor: async (mon) => {
        processedIds.push(mon._id.toString());
        await Monitor.findByIdAndUpdate(mon._id, {
          $set: {
            lockedUntil: null,
            nextCheckAt: new Date(Date.now() + 60000),
          },
        });
      },
    });

    scheduler.start();
    await new Promise((resolve) => setTimeout(resolve, 400));
    await scheduler.stop();
    assert.strictEqual(scheduler.isRunning(), false);

    assert.ok(
      processedIds.includes(activeMonitorId.toString()),
      'Expected scheduler to process due active monitor',
    );
    assert.ok(
      !processedIds.includes(inactiveMonitorId.toString()),
      'Expected scheduler to skip inactive monitor',
    );
    passed.push('Scheduler checks active due monitors, skips inactive monitors, and shuts down cleanly');
  } finally {
    const ids = [activeMonitorId, inactiveMonitorId].filter(Boolean);
    if (ids.length > 0) {
      await Promise.allSettled([
        Check.deleteMany({ monitorId: { $in: ids } }),
        Incident.deleteMany({ monitorId: { $in: ids } }),
        Monitor.deleteMany({ _id: { $in: ids } }),
      ]);
    }
    await disconnectDB();
  }
}

async function run() {
  const passed = [];
  await runUnitTests(passed);
  await runIntegrationTests(passed);

  console.log('Phase 4 monitoring verification passed:');
  for (const item of passed) {
    console.log(`  [PASS] ${item}`);
  }
}

run().catch((err) => {
  console.error('Phase 4 monitoring verification FAILED:', err);
  process.exit(1);
});
