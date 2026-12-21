const dns = require('dns');
const net = require('net');

function isNonPublicIpv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }

  const [a, b, c] = parts;

  if (a === 0) return true; // 0.0.0.0/8 (this network / unspecified)
  if (a === 10) return true; // 10.0.0.0/8 (private)
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (private)
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // 192.0.0.0/24, TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 (private)
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 (benchmarking)
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // 224.0.0.0/4 multicast & 240.0.0.0/4 reserved/broadcast

  return false;
}

function parseMappedIpv4(ipv6) {
  const lower = ipv6.toLowerCase();
  if (!lower.startsWith('::ffff:')) {
    return null;
  }

  const tail = lower.slice(7);
  if (net.isIP(tail) === 4) {
    return tail;
  }

  const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(tail);
  if (!hexMatch) {
    return null;
  }

  const high = Number.parseInt(hexMatch[1], 16);
  const low = Number.parseInt(hexMatch[2], 16);
  return `${(high >> 8) & 255}.${high & 255}.${(low >> 8) & 255}.${low & 255}`;
}

function isNonPublicIpv6(rawIp) {
  const ip = rawIp.toLowerCase().replace(/^\[|\]$/g, '');

  if (ip === '::' || ip === '::1') return true; // unspecified / loopback
  if (ip.startsWith('::ffff:')) {
    const mapped = parseMappedIpv4(ip);
    return mapped ? isNonPublicIpv4(mapped) : true;
  }
  if (/^::\d+\.\d+\.\d+\.\d+$/.test(ip)) return true; // deprecated IPv4-compatible
  if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // fc00::/7 ULA
  if (/^fe[89ab]/.test(ip)) return true; // fe80::/10 link-local
  if (ip.startsWith('ff')) return true; // ff00::/8 multicast
  if (ip.startsWith('2001:db8:') || ip === '2001:db8') return true; // documentation

  return false;
}

function isNonPublicIp(rawIp) {
  const ip = String(rawIp || '').trim().replace(/^\[|\]$/g, '');
  const version = net.isIP(ip);

  if (version === 4) return isNonPublicIpv4(ip);
  if (version === 6) return isNonPublicIpv6(ip);
  return true;
}

function isBlockedHostname(rawHostname) {
  const host = String(rawHostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost')) return true;

  if (net.isIP(host) !== 0) {
    return isNonPublicIp(host);
  }

  return false;
}

async function resolveAndValidateHost(urlString, dnsLookup = dns.promises.lookup) {
  let parsed;
  try {
    parsed = new URL(urlString);
  } catch {
    return { ok: false, error: 'blocked', reason: 'Invalid URL' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'blocked', reason: 'Unsupported URL protocol' };
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '');

  if (isBlockedHostname(hostname)) {
    return { ok: false, error: 'blocked', reason: 'Target host is not a public address' };
  }

  const literalVersion = net.isIP(hostname);
  if (literalVersion !== 0) {
    return {
      ok: true,
      url: parsed,
      hostname,
      address: hostname,
      family: literalVersion,
    };
  }

  let records;
  try {
    records = await dnsLookup(hostname, { all: true, verbatim: true });
  } catch {
    return { ok: false, error: 'dns', reason: 'DNS resolution failed' };
  }

  if (!Array.isArray(records) || records.length === 0) {
    return { ok: false, error: 'dns', reason: 'DNS returned no addresses' };
  }

  for (const record of records) {
    if (!record || !record.address || isNonPublicIp(record.address)) {
      return { ok: false, error: 'blocked', reason: 'Resolved IP address is not public' };
    }
  }

  const selected = records[0];
  return {
    ok: true,
    url: parsed,
    hostname,
    address: selected.address,
    family: selected.family || net.isIP(selected.address),
  };
}

module.exports = {
  isNonPublicIp,
  isBlockedHostname,
  resolveAndValidateHost,
};
