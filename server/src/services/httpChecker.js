const dns = require('dns');
const http = require('http');
const https = require('https');
const net = require('net');
const { resolveAndValidateHost } = require('../utils/urlSafety');

function classifyRequestError(err) {
  const code = err && err.code;
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
    return 'dns';
  }
  if (code === 'ETIMEDOUT' || code === 'ESOCKETTIMEDOUT' || code === 'ABORT_ERR') {
    return 'timeout';
  }
  return 'connection';
}

async function performHttpCheck(monitor, deps = {}) {
  const dnsLookup = deps.dnsLookup || dns.promises.lookup;
  const httpModule = deps.httpModule || http;
  const httpsModule = deps.httpsModule || https;
  const now = deps.now || Date.now;

  const checkedAt = new Date(now());
  const timeoutMs = Number.isInteger(monitor.timeoutMs) && monitor.timeoutMs > 0
    ? monitor.timeoutMs
    : 5000;
  const expectedStatus = Number.isInteger(monitor.expectedStatus)
    ? monitor.expectedStatus
    : 200;
  const method = monitor.method === 'HEAD' ? 'HEAD' : 'GET';

  const resolved = await resolveAndValidateHost(monitor.url, dnsLookup);
  if (!resolved.ok) {
    return {
      checkedAt,
      ok: false,
      statusCode: null,
      latencyMs: 0,
      error: resolved.error,
    };
  }

  const { url: parsed, hostname, address, family } = resolved;
  const transport = parsed.protocol === 'https:' ? httpsModule : httpModule;
  const port = parsed.port
    ? Number.parseInt(parsed.port, 10)
    : parsed.protocol === 'https:'
      ? 443
      : 80;

  const startedAt = now();

  return new Promise((resolve) => {
    let settled = false;
    let timer = null;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(result);
    };

    const requestOptions = {
      protocol: parsed.protocol,
      hostname,
      port,
      path: `${parsed.pathname}${parsed.search}`,
      method,
      agent: false,
      headers: {
        'User-Agent': 'PulseWatch/1.0',
        Host: parsed.host,
      },
      // Pin outbound connection to the validated IP to protect against DNS rebinding.
      lookup: (_host, options, callback) => {
        if (options && options.all) {
          callback(null, [{ address, family }]);
        } else {
          callback(null, address, family);
        }
      },
    };

    if (parsed.protocol === 'https:' && net.isIP(hostname) === 0) {
      requestOptions.servername = hostname;
    }

    let req;
    try {
      req = transport.request(requestOptions, (res) => {
        const latencyMs = Math.max(0, now() - startedAt);
        const statusCode = typeof res.statusCode === 'number' ? res.statusCode : null;

        // Do not follow redirects and drain body so the socket closes cleanly.
        if (typeof res.resume === 'function') {
          res.resume();
        }

        const ok = statusCode === expectedStatus;
        finish({
          checkedAt,
          ok,
          statusCode,
          latencyMs,
          error: ok ? null : 'status_mismatch',
        });
      });
    } catch (err) {
      finish({
        checkedAt,
        ok: false,
        statusCode: null,
        latencyMs: Math.max(0, now() - startedAt),
        error: classifyRequestError(err),
      });
      return;
    }

    timer = setTimeout(() => {
      const latencyMs = Math.max(0, now() - startedAt);
      if (typeof req.destroy === 'function') {
        req.destroy(Object.assign(new Error('Request timed out'), { code: 'ETIMEDOUT' }));
      }
      finish({
        checkedAt,
        ok: false,
        statusCode: null,
        latencyMs,
        error: 'timeout',
      });
    }, timeoutMs);

    req.on('error', (err) => {
      finish({
        checkedAt,
        ok: false,
        statusCode: null,
        latencyMs: Math.max(0, now() - startedAt),
        error: classifyRequestError(err),
      });
    });

    req.end();
  });
}

module.exports = {
  performHttpCheck,
};
