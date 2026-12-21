const net = require('net');
const mongoose = require('mongoose');
const { createHttpError } = require('../utils/httpError');

const ALLOWED_METHODS = ['GET', 'HEAD'];
const ALLOWED_INTERVALS = [30, 60, 300];
const ALLOWED_FIELDS = new Set([
  'name',
  'url',
  'method',
  'intervalSec',
  'timeoutMs',
  'expectedStatus',
  'failureThreshold',
  'recoveryThreshold',
  'isActive',
]);

const MAX_NAME_LENGTH = 100;
const MIN_TIMEOUT_MS = 1000;
const MAX_TIMEOUT_MS = 30000;
const MIN_THRESHOLD = 1;
const MAX_THRESHOLD = 10;

function isPrivateIpv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }

  const [a, b] = parts;
  if (a === 127 || a === 10 || a === 0) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true;
  return false;
}

function isBlockedHostname(rawHostname) {
  const host = rawHostname.toLowerCase().replace(/^\[|\]$/g, '');

  if (host === 'localhost' || host.endsWith('.localhost')) {
    return true;
  }

  const ipVersion = net.isIP(host);
  if (ipVersion === 4) {
    return isPrivateIpv4(host);
  }

  if (ipVersion === 6) {
    if (host === '::1' || host === '::') return true;
    if (host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) return true;
    if (host.startsWith('::ffff:')) {
      const mapped = host.slice(7);
      if (net.isIP(mapped) === 4) {
        return isPrivateIpv4(mapped);
      }
    }
  }

  return false;
}

function validateUrl(value) {
  if (typeof value !== 'string' || !value.trim()) {
    return 'url must be a non-empty string';
  }

  let parsed;
  try {
    parsed = new URL(value.trim());
  } catch {
    return 'url must be a valid HTTP or HTTPS URL';
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return 'url protocol must be http or https';
  }

  if (isBlockedHostname(parsed.hostname)) {
    return 'url must not target localhost, loopback, or private IP addresses';
  }

  return null;
}

function validatePositiveBoundedInt(value, field, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) {
    return `${field} must be an integer between ${min} and ${max}`;
  }
  return null;
}

function validateField(field, value) {
  switch (field) {
    case 'name':
      if (typeof value !== 'string' || !value.trim()) {
        return 'name must be a non-empty string';
      }
      if (value.trim().length > MAX_NAME_LENGTH) {
        return `name must be at most ${MAX_NAME_LENGTH} characters`;
      }
      return null;

    case 'url':
      return validateUrl(value);

    case 'method':
      if (!ALLOWED_METHODS.includes(value)) {
        return `method must be one of: ${ALLOWED_METHODS.join(', ')}`;
      }
      return null;

    case 'intervalSec':
      if (!ALLOWED_INTERVALS.includes(value)) {
        return `intervalSec must be one of: ${ALLOWED_INTERVALS.join(', ')}`;
      }
      return null;

    case 'timeoutMs':
      return validatePositiveBoundedInt(value, 'timeoutMs', MIN_TIMEOUT_MS, MAX_TIMEOUT_MS);

    case 'expectedStatus':
      return validatePositiveBoundedInt(value, 'expectedStatus', 100, 599);

    case 'failureThreshold':
      return validatePositiveBoundedInt(value, 'failureThreshold', MIN_THRESHOLD, MAX_THRESHOLD);

    case 'recoveryThreshold':
      return validatePositiveBoundedInt(value, 'recoveryThreshold', MIN_THRESHOLD, MAX_THRESHOLD);

    case 'isActive':
      if (typeof value !== 'boolean') {
        return 'isActive must be a boolean';
      }
      return null;

    default:
      return `${field} is not a supported field`;
  }
}

function ensurePlainObject(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw createHttpError(400, 'Request body must be a JSON object');
  }
}

function sanitizeFields(body, { isCreate }) {
  ensurePlainObject(body);

  const keys = Object.keys(body);
  const errors = [];
  const data = {};

  for (const key of keys) {
    if (!ALLOWED_FIELDS.has(key)) {
      errors.push(`${key} is not a supported field`);
      continue;
    }

    const fieldError = validateField(key, body[key]);
    if (fieldError) {
      errors.push(fieldError);
      continue;
    }

    data[key] = key === 'name' || key === 'url' ? body[key].trim() : body[key];
  }

  if (isCreate) {
    if (!Object.prototype.hasOwnProperty.call(body, 'name')) {
      errors.push('name is required');
    }
    if (!Object.prototype.hasOwnProperty.call(body, 'url')) {
      errors.push('url is required');
    }
  } else if (keys.length === 0) {
    errors.push('At least one updatable field is required');
  }

  if (errors.length > 0) {
    throw createHttpError(400, 'Validation failed', errors);
  }

  return data;
}

function validateMonitorCreate(body) {
  return sanitizeFields(body, { isCreate: true });
}

function validateMonitorUpdate(body) {
  return sanitizeFields(body, { isCreate: false });
}

function assertValidObjectId(id, label = 'monitor ID') {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw createHttpError(400, `Invalid ${label}`);
  }
}

module.exports = {
  validateMonitorCreate,
  validateMonitorUpdate,
  assertValidObjectId,
};
