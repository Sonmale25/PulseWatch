const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

export class ApiError extends Error {
  constructor(message, status, details = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = Array.isArray(details) ? details : null;
  }
}

async function request(path, options = {}) {
  const headers = {
    Accept: 'application/json',
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {}),
  };

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError(
      'Unable to reach the PulseWatch API. Verify the backend server is running.',
      0,
    );
  }

  let payload = null;
  const text = await response.text();
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const errorObj = payload && payload.error ? payload.error : null;
    const message = (errorObj && errorObj.message) || `Request failed (${response.status})`;
    const details = errorObj && errorObj.details ? errorObj.details : null;
    throw new ApiError(message, response.status, details);
  }

  return payload;
}

export async function getDashboardStats() {
  const res = await request('/api/dashboard/stats');
  return res.data;
}

export async function listMonitors() {
  const res = await request('/api/monitors');
  return res.data;
}

export async function getMonitor(id) {
  const res = await request(`/api/monitors/${encodeURIComponent(id)}`);
  return res.data;
}

export async function createMonitor(data) {
  const res = await request('/api/monitors', {
    method: 'POST',
    body: data,
  });
  return res.data;
}

export async function updateMonitor(id, data) {
  const res = await request(`/api/monitors/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: data,
  });
  return res.data;
}

export async function deleteMonitor(id) {
  const res = await request(`/api/monitors/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  return res.data;
}

export async function getMonitorChecks(id) {
  const res = await request(`/api/monitors/${encodeURIComponent(id)}/checks`);
  return res.data;
}

export async function getMonitorUptime(id) {
  const res = await request(`/api/monitors/${encodeURIComponent(id)}/uptime`);
  return res.data;
}

export async function runMonitorCheckNow(id) {
  const res = await request(`/api/monitors/${encodeURIComponent(id)}/check-now`, {
    method: 'POST',
  });
  return res.data;
}

export async function listIncidents(status) {
  const query = status === 'open' || status === 'resolved' ? `?status=${status}` : '';
  const res = await request(`/api/incidents${query}`);
  return res.data;
}

export async function getHealth() {
  return request('/health');
}
