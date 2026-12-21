import { useEffect, useState } from 'react';
import { ErrorBanner } from './StateViews.jsx';

const DEFAULT_FORM = {
  name: '',
  url: '',
  method: 'GET',
  intervalSec: 60,
  timeoutMs: 5000,
  expectedStatus: 200,
  failureThreshold: 3,
  recoveryThreshold: 2,
  isActive: true,
};

function toFormState(monitor) {
  if (!monitor) return { ...DEFAULT_FORM };
  return {
    name: monitor.name || '',
    url: monitor.url || '',
    method: monitor.method || 'GET',
    intervalSec: monitor.intervalSec ?? 60,
    timeoutMs: monitor.timeoutMs ?? 5000,
    expectedStatus: monitor.expectedStatus ?? 200,
    failureThreshold: monitor.failureThreshold ?? 3,
    recoveryThreshold: monitor.recoveryThreshold ?? 2,
    isActive: typeof monitor.isActive === 'boolean' ? monitor.isActive : true,
  };
}

function validateClient(form) {
  const errors = [];
  const trimmedName = form.name.trim();
  const trimmedUrl = form.url.trim();

  if (!trimmedName) {
    errors.push('Monitor name is required.');
  } else if (trimmedName.length > 100) {
    errors.push('Monitor name must be at most 100 characters.');
  }

  if (!trimmedUrl) {
    errors.push('URL is required.');
  } else {
    try {
      const parsed = new URL(trimmedUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        errors.push('URL must start with http:// or https://.');
      }
    } catch {
      errors.push('URL must be a valid HTTP or HTTPS URL.');
    }
  }

  const timeoutMs = Number(form.timeoutMs);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 30000) {
    errors.push('Timeout must be a whole number between 1000 and 30000 ms.');
  }

  const expectedStatus = Number(form.expectedStatus);
  if (!Number.isInteger(expectedStatus) || expectedStatus < 100 || expectedStatus > 599) {
    errors.push('Expected HTTP status must be a whole number between 100 and 599.');
  }

  const failureThreshold = Number(form.failureThreshold);
  if (!Number.isInteger(failureThreshold) || failureThreshold < 1 || failureThreshold > 10) {
    errors.push('Failure threshold must be between 1 and 10.');
  }

  const recoveryThreshold = Number(form.recoveryThreshold);
  if (!Number.isInteger(recoveryThreshold) || recoveryThreshold < 1 || recoveryThreshold > 10) {
    errors.push('Recovery threshold must be between 1 and 10.');
  }

  return errors;
}

export function MonitorFormModal({ open, monitor = null, onSubmit, onClose }) {
  const isEditing = Boolean(monitor);
  const [form, setForm] = useState(() => toFormState(monitor));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (open) {
      setForm(toFormState(monitor));
      setError(null);
      setSubmitting(false);
    }
  }, [open, monitor]);

  if (!open) return null;

  function handleChange(event) {
    const { name, value, type, checked } = event.target;
    setForm((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;

    const clientErrors = validateClient(form);
    if (clientErrors.length > 0) {
      setError({ message: 'Please fix the following errors:', details: clientErrors });
      return;
    }

    const normalized = {
      name: form.name.trim(),
      url: form.url.trim(),
      method: form.method,
      intervalSec: Number(form.intervalSec),
      timeoutMs: Number(form.timeoutMs),
      expectedStatus: Number(form.expectedStatus),
      failureThreshold: Number(form.failureThreshold),
      recoveryThreshold: Number(form.recoveryThreshold),
      isActive: Boolean(form.isActive),
    };

    let payload = normalized;
    if (isEditing) {
      const original = toFormState(monitor);
      payload = {};
      for (const key of Object.keys(normalized)) {
        if (normalized[key] !== original[key]) {
          payload[key] = normalized[key];
        }
      }
      if (Object.keys(payload).length === 0) {
        onClose();
        return;
      }
    }

    setSubmitting(true);
    setError(null);

    try {
      await onSubmit(payload);
      onClose();
    } catch (err) {
      setError({
        message: err.message || 'Failed to save monitor.',
        details: err.details || null,
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="monitor-modal-title">
      <div className="modal-card">
        <div className="modal-header">
          <h2 id="monitor-modal-title">{isEditing ? 'Edit monitor' : 'Add monitor'}</h2>
          <button
            type="button"
            className="modal-close"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close dialog"
          >
            &times;
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <div className="modal-body">
            <ErrorBanner error={error} />

            <div className="form-grid">
              <div className="form-field form-span-2">
                <label htmlFor="monitor-name">Monitor name</label>
                <input
                  id="monitor-name"
                  name="name"
                  type="text"
                  maxLength={100}
                  placeholder="Production API"
                  value={form.name}
                  onChange={handleChange}
                  disabled={submitting}
                  required
                />
              </div>

              <div className="form-field form-span-2">
                <label htmlFor="monitor-url">Endpoint URL</label>
                <input
                  id="monitor-url"
                  name="url"
                  type="url"
                  placeholder="https://example.com/health"
                  value={form.url}
                  onChange={handleChange}
                  disabled={submitting}
                  required
                />
                <span className="field-hint">Public HTTP or HTTPS endpoints only (localhost/private IPs are blocked).</span>
              </div>

              <div className="form-field">
                <label htmlFor="monitor-method">HTTP method</label>
                <select
                  id="monitor-method"
                  name="method"
                  value={form.method}
                  onChange={handleChange}
                  disabled={submitting}
                >
                  <option value="GET">GET</option>
                  <option value="HEAD">HEAD</option>
                </select>
              </div>

              <div className="form-field">
                <label htmlFor="monitor-interval">Check interval</label>
                <select
                  id="monitor-interval"
                  name="intervalSec"
                  value={form.intervalSec}
                  onChange={handleChange}
                  disabled={submitting}
                >
                  <option value={30}>Every 30 seconds</option>
                  <option value={60}>Every 1 minute</option>
                  <option value={300}>Every 5 minutes</option>
                </select>
              </div>

              <div className="form-field">
                <label htmlFor="monitor-timeout">Timeout (ms)</label>
                <input
                  id="monitor-timeout"
                  name="timeoutMs"
                  type="number"
                  min={1000}
                  max={30000}
                  step={500}
                  value={form.timeoutMs}
                  onChange={handleChange}
                  disabled={submitting}
                />
              </div>

              <div className="form-field">
                <label htmlFor="monitor-status">Expected status</label>
                <input
                  id="monitor-status"
                  name="expectedStatus"
                  type="number"
                  min={100}
                  max={599}
                  value={form.expectedStatus}
                  onChange={handleChange}
                  disabled={submitting}
                />
              </div>

              <div className="form-field">
                <label htmlFor="monitor-failure-threshold">Failure threshold</label>
                <input
                  id="monitor-failure-threshold"
                  name="failureThreshold"
                  type="number"
                  min={1}
                  max={10}
                  value={form.failureThreshold}
                  onChange={handleChange}
                  disabled={submitting}
                />
              </div>

              <div className="form-field">
                <label htmlFor="monitor-recovery-threshold">Recovery threshold</label>
                <input
                  id="monitor-recovery-threshold"
                  name="recoveryThreshold"
                  type="number"
                  min={1}
                  max={10}
                  value={form.recoveryThreshold}
                  onChange={handleChange}
                  disabled={submitting}
                />
              </div>

              <div className="form-field form-span-2">
                <label className="toggle-label" htmlFor="monitor-active">
                  <input
                    id="monitor-active"
                    name="isActive"
                    type="checkbox"
                    checked={form.isActive}
                    onChange={handleChange}
                    disabled={submitting}
                  />
                  <span>Active monitoring enabled</span>
                </label>
                <span className="field-hint">Paused monitors are skipped by the background scheduler.</span>
              </div>
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? 'Saving...' : isEditing ? 'Save changes' : 'Create monitor'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
