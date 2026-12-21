import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  deleteMonitor,
  getMonitor,
  getMonitorChecks,
  getMonitorUptime,
  listIncidents,
  runMonitorCheckNow,
  updateMonitor,
} from '../services/api.js';
import {
  formatDateTime,
  formatDuration,
  formatErrorLabel,
  formatInterval,
  formatLatency,
  formatRelativeTime,
  formatUptime,
} from '../utils/format.js';
import {
  ActiveBadge,
  CheckResultBadge,
  IncidentStatusBadge,
  MonitorStateBadge,
} from '../components/StatusBadge.jsx';
import { EmptyState, ErrorBanner, LoadingState } from '../components/StateViews.jsx';
import { MonitorFormModal } from '../components/MonitorFormModal.jsx';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';

export function MonitorDetailPage() {
  const { monitorId } = useParams();
  const navigate = useNavigate();

  const [monitor, setMonitor] = useState(null);
  const [checks, setChecks] = useState([]);
  const [uptime, setUptime] = useState(null);
  const [incidents, setIncidents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);

  const [checkingNow, setCheckingNow] = useState(false);
  const [checkFeedback, setCheckFeedback] = useState(null);

  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState(null);

  const loadDetail = useCallback(async ({ silent = false } = {}) => {
    if (silent) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    try {
      const [monitorData, checksData, uptimeData, allIncidents] = await Promise.all([
        getMonitor(monitorId),
        getMonitorChecks(monitorId),
        getMonitorUptime(monitorId),
        listIncidents(),
      ]);

      const monitorIncidents = (Array.isArray(allIncidents) ? allIncidents : []).filter(
        (incident) => incident.monitorId && incident.monitorId._id === monitorId,
      );

      setMonitor(monitorData);
      setChecks(Array.isArray(checksData) ? checksData : []);
      setUptime(uptimeData || null);
      setIncidents(monitorIncidents);
      setError(null);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [monitorId]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  async function handleRunCheckNow() {
    if (checkingNow) return;
    setCheckingNow(true);
    setCheckFeedback(null);

    try {
      const result = await runMonitorCheckNow(monitorId);
      setCheckFeedback({ type: result.check.ok ? 'success' : 'failure', result });
      await loadDetail({ silent: true });
    } catch (err) {
      setCheckFeedback({
        type: 'error',
        message: err.message || 'Unable to run check.',
      });
    } finally {
      setCheckingNow(false);
    }
  }

  async function handleUpdate(payload) {
    await updateMonitor(monitorId, payload);
    await loadDetail({ silent: true });
  }

  async function handleDelete() {
    if (deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteMonitor(monitorId);
      navigate('/monitors');
    } catch (err) {
      setDeleteError(err.message || 'Failed to delete monitor.');
    } finally {
      setDeleting(false);
    }
  }

  if (loading && !monitor) {
    return (
      <div className="page">
        <LoadingState message="Loading monitor details..." />
      </div>
    );
  }

  if (error && !monitor) {
    return (
      <div className="page">
        <div className="breadcrumb">
          <Link to="/monitors">&larr; Back to monitors</Link>
        </div>
        <ErrorBanner error={error} onRetry={() => loadDetail()} />
      </div>
    );
  }

  return (
    <div className="page">
      <div className="breadcrumb">
        <Link to="/monitors">&larr; Back to monitors</Link>
      </div>

      <div className="page-header">
        <div>
          <div className="detail-title-row">
            <h1>{monitor.name}</h1>
            <MonitorStateBadge state={monitor.state} />
            <ActiveBadge isActive={monitor.isActive} />
          </div>
          <p className="mono-muted page-url">{monitor.url}</p>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleRunCheckNow}
            disabled={checkingNow}
          >
            {checkingNow ? 'Checking...' : 'Run Check Now'}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => loadDetail({ silent: true })}
            disabled={refreshing || checkingNow}
          >
            {refreshing ? 'Refreshing...' : 'Refresh'}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setEditOpen(true)}
            disabled={checkingNow}
          >
            Edit
          </button>
          <button
            type="button"
            className="btn btn-danger-ghost"
            onClick={() => {
              setDeleteError(null);
              setDeleteOpen(true);
            }}
            disabled={checkingNow}
          >
            Delete
          </button>
        </div>
      </div>

      {checkFeedback && checkFeedback.type === 'error' && (
        <ErrorBanner error={checkFeedback.message} />
      )}

      {checkFeedback && checkFeedback.type !== 'error' && (
        <div
          className={`check-result-banner ${checkFeedback.type === 'success' ? 'check-result-ok' : 'check-result-fail'}`}
          role="status"
          aria-live="polite"
        >
          <div>
            <strong>
              {checkFeedback.result.check.ok ? 'Check succeeded:' : 'Check failed:'}
            </strong>{' '}
            {checkFeedback.result.check.statusCode !== null
              ? `HTTP ${checkFeedback.result.check.statusCode}`
              : 'No HTTP status'}
            {' · '}
            {formatLatency(checkFeedback.result.check.latencyMs)}
            {!checkFeedback.result.check.ok && checkFeedback.result.check.error
              ? ` · ${formatErrorLabel(checkFeedback.result.check.error)}`
              : ''}
            {' · '}
            Monitor state: <strong>{checkFeedback.result.monitorState}</strong>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setCheckFeedback(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      <ErrorBanner error={error} onRetry={() => loadDetail({ silent: true })} />

      <section className="panel">
        <div className="panel-header">
          <h2>Configuration &amp; status</h2>
        </div>
        <div className="meta-grid">
          <div className="meta-item">
            <span className="meta-label">24h uptime (check-based)</span>
            <span className="meta-value mono">
              {uptime && uptime.totalChecks > 0
                ? (
                  <>
                    {formatUptime(uptime.uptimePercentage)}{' '}
                    <span className="uptime-meta">
                      ({uptime.successfulChecks}/{uptime.totalChecks} checks)
                    </span>
                  </>
                )
                : 'N/A (0 checks)'}
            </span>
          </div>
          <div className="meta-item">
            <span className="meta-label">HTTP method</span>
            <span className="meta-value mono">{monitor.method}</span>
          </div>
          <div className="meta-item">
            <span className="meta-label">Check interval</span>
            <span className="meta-value">{formatInterval(monitor.intervalSec)}</span>
          </div>
          <div className="meta-item">
            <span className="meta-label">Timeout</span>
            <span className="meta-value mono">{monitor.timeoutMs} ms</span>
          </div>
          <div className="meta-item">
            <span className="meta-label">Expected status</span>
            <span className="meta-value mono">HTTP {monitor.expectedStatus}</span>
          </div>
          <div className="meta-item">
            <span className="meta-label">Failure threshold</span>
            <span className="meta-value">{monitor.failureThreshold} consecutive</span>
          </div>
          <div className="meta-item">
            <span className="meta-label">Recovery threshold</span>
            <span className="meta-value">{monitor.recoveryThreshold} consecutive</span>
          </div>
          <div className="meta-item">
            <span className="meta-label">Last checked</span>
            <span className="meta-value" title={formatDateTime(monitor.lastCheckedAt)}>
              {monitor.lastCheckedAt ? `${formatRelativeTime(monitor.lastCheckedAt)} (${formatDateTime(monitor.lastCheckedAt)})` : 'Never'}
            </span>
          </div>
          <div className="meta-item">
            <span className="meta-label">Consecutive counts</span>
            <span className="meta-value">
              {monitor.consecutiveSuccesses} successes · {monitor.consecutiveFailures} failures
            </span>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2>Check history</h2>
          <span className="panel-count">Latest {checks.length} (max 50)</span>
        </div>
        {checks.length === 0 ? (
          <EmptyState
            title="No checks recorded yet"
            description="Once the background scheduler runs a check for this monitor, results will appear here."
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Result</th>
                  <th>HTTP status</th>
                  <th>Latency</th>
                  <th>Error category</th>
                </tr>
              </thead>
              <tbody>
                {checks.map((check) => (
                  <tr key={check._id}>
                    <td className="mono">{formatDateTime(check.checkedAt)}</td>
                    <td><CheckResultBadge ok={check.ok} /></td>
                    <td className="mono">{check.statusCode ?? '—'}</td>
                    <td className="mono">{formatLatency(check.latencyMs)}</td>
                    <td>{check.ok ? '—' : formatErrorLabel(check.error)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2>Recent incidents</h2>
          <Link className="panel-link" to="/incidents">All incidents</Link>
        </div>
        {incidents.length === 0 ? (
          <EmptyState
            title="No incidents for this monitor"
            description="No downtime incidents have been recorded for this endpoint."
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Status</th>
                  <th>Started</th>
                  <th>Resolved</th>
                  <th>Duration</th>
                  <th>Last error</th>
                </tr>
              </thead>
              <tbody>
                {incidents.map((incident) => (
                  <tr key={incident._id} className={incident.status === 'open' ? 'row-incident-open' : ''}>
                    <td><IncidentStatusBadge status={incident.status} /></td>
                    <td>{formatDateTime(incident.startedAt)}</td>
                    <td>{formatDateTime(incident.resolvedAt)}</td>
                    <td className="mono">{formatDuration(incident.durationMs)}</td>
                    <td>{formatErrorLabel(incident.lastError)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <MonitorFormModal
        open={editOpen}
        monitor={monitor}
        onSubmit={handleUpdate}
        onClose={() => setEditOpen(false)}
      />

      <ConfirmDialog
        open={deleteOpen}
        title="Delete monitor"
        message={`Delete "${monitor.name}"? All associated check history and incidents will be permanently removed.`}
        confirmLabel="Delete monitor"
        busy={deleting}
        error={deleteError}
        onConfirm={handleDelete}
        onCancel={() => setDeleteOpen(false)}
      />
    </div>
  );
}
