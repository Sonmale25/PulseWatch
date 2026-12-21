import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  createMonitor,
  getDashboardStats,
  getMonitorChecks,
  getMonitorUptime,
  listIncidents,
  listMonitors,
} from '../services/api.js';
import {
  formatDateTime,
  formatErrorLabel,
  formatInterval,
  formatLatency,
  formatRelativeTime,
  formatUptime,
} from '../utils/format.js';
import {
  ActiveBadge,
  IncidentStatusBadge,
  MonitorStateBadge,
} from '../components/StatusBadge.jsx';
import { EmptyState, ErrorBanner, LoadingState } from '../components/StateViews.jsx';
import { MonitorFormModal } from '../components/MonitorFormModal.jsx';

const AUTO_REFRESH_MS = 20000;
const MAX_LATENCY_LOOKUPS = 10;

export function DashboardPage() {
  const [stats, setStats] = useState(null);
  const [monitors, setMonitors] = useState([]);
  const [incidents, setIncidents] = useState([]);
  const [latestLatencyById, setLatestLatencyById] = useState({});
  const [uptimeById, setUptimeById] = useState({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const mountedRef = useRef(true);

  const loadDashboard = useCallback(async ({ silent = false } = {}) => {
    if (silent) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    try {
      const [statsData, monitorsData, incidentsData] = await Promise.all([
        getDashboardStats(),
        listMonitors(),
        listIncidents(),
      ]);

      const safeMonitors = Array.isArray(monitorsData) ? monitorsData : [];
      const candidates = safeMonitors
        .filter((m) => Boolean(m.lastCheckedAt))
        .slice(0, MAX_LATENCY_LOOKUPS);

      const latencyMap = {};
      const uptimeMap = {};
      if (candidates.length > 0) {
        const results = await Promise.allSettled(
          candidates.map(async (m) => {
            const [checks, uptime] = await Promise.all([
              getMonitorChecks(m._id),
              getMonitorUptime(m._id),
            ]);
            return {
              id: m._id,
              latest: Array.isArray(checks) ? checks[0] : null,
              uptime,
            };
          }),
        );
        for (const item of results) {
          if (item.status === 'fulfilled') {
            if (item.value.latest) {
              latencyMap[item.value.id] = item.value.latest.latencyMs;
            }
            if (item.value.uptime) {
              uptimeMap[item.value.id] = item.value.uptime;
            }
          }
        }
      }

      if (!mountedRef.current) return;
      setStats(statsData);
      setMonitors(safeMonitors);
      setIncidents(Array.isArray(incidentsData) ? incidentsData.slice(0, 5) : []);
      setLatestLatencyById(latencyMap);
      setUptimeById(uptimeMap);
      setLastUpdated(new Date());
      setError(null);
    } catch (err) {
      if (!mountedRef.current) return;
      setError(err);
    } finally {
      if (mountedRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    loadDashboard();

    const timer = setInterval(() => {
      loadDashboard({ silent: true });
    }, AUTO_REFRESH_MS);

    return () => {
      mountedRef.current = false;
      clearInterval(timer);
    };
  }, [loadDashboard]);

  async function handleCreateMonitor(payload) {
    await createMonitor(payload);
    await loadDashboard({ silent: true });
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Dashboard</h1>
          <p className="page-subtitle">
            {lastUpdated
              ? `Updated ${formatDateTime(lastUpdated)} · Auto-refreshes every 20s`
              : 'Live uptime overview across your monitored endpoints'}
          </p>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => loadDashboard({ silent: true })}
            disabled={loading || refreshing}
          >
            {refreshing ? 'Refreshing...' : 'Refresh'}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setAddModalOpen(true)}
          >
            + Add monitor
          </button>
        </div>
      </div>

      <ErrorBanner error={error} onRetry={() => loadDashboard()} />

      {loading && !stats ? (
        <LoadingState message="Loading dashboard data..." />
      ) : (
        <>
          <section className="stats-grid" aria-label="Dashboard summary">
            <div className="stat-card">
              <span className="stat-label">Total monitors</span>
              <span className="stat-value">{stats ? stats.totalMonitors : '—'}</span>
            </div>
            <div className="stat-card stat-card-up">
              <span className="stat-label">Operational</span>
              <span className="stat-value">{stats ? stats.upMonitors : '—'}</span>
            </div>
            <div className="stat-card stat-card-down">
              <span className="stat-label">Down</span>
              <span className="stat-value">{stats ? stats.downMonitors : '—'}</span>
            </div>
            <div className="stat-card stat-card-unknown">
              <span className="stat-label">Unknown</span>
              <span className="stat-value">{stats ? stats.unknownMonitors : '—'}</span>
            </div>
            <div className={`stat-card ${stats && stats.openIncidents > 0 ? 'stat-card-warn' : ''}`}>
              <span className="stat-label">Open incidents</span>
              <span className="stat-value">{stats ? stats.openIncidents : '—'}</span>
            </div>
          </section>

          <section className="panel">
            <div className="panel-header">
              <h2>Monitors overview</h2>
              <Link className="panel-link" to="/monitors">View all</Link>
            </div>
            {monitors.length === 0 ? (
              <EmptyState
                title="No monitors yet"
                description="Add an HTTP or HTTPS endpoint to start tracking uptime and detecting incidents."
                action={(
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => setAddModalOpen(true)}
                  >
                    + Add your first monitor
                  </button>
                )}
              />
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Status</th>
                      <th>Monitor</th>
                      <th>Method / Interval</th>
                      <th>Last checked</th>
                      <th>24h uptime</th>
                      <th>Latency</th>
                      <th className="align-right">Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {monitors.map((monitor) => {
                      const uptime = uptimeById[monitor._id];
                      return (
                      <tr key={monitor._id}>
                        <td>
                          <div className="status-stack">
                            <MonitorStateBadge state={monitor.state} />
                            {!monitor.isActive && <ActiveBadge isActive={false} />}
                          </div>
                        </td>
                        <td>
                          <Link className="monitor-name" to={`/monitors/${monitor._id}`}>
                            {monitor.name}
                          </Link>
                          <div className="mono-muted truncate-url">{monitor.url}</div>
                        </td>
                        <td>
                          <span className="mono-tag">{monitor.method}</span>{' '}
                          <span className="muted">{formatInterval(monitor.intervalSec)}</span>
                        </td>
                        <td title={formatDateTime(monitor.lastCheckedAt)}>
                          {formatRelativeTime(monitor.lastCheckedAt)}
                        </td>
                        <td>
                          {uptime && uptime.totalChecks > 0 ? (
                            <span className="mono">
                              {formatUptime(uptime.uptimePercentage)}{' '}
                              <span className="uptime-meta">({uptime.totalChecks})</span>
                            </span>
                          ) : (
                            <span className="muted">N/A</span>
                          )}
                        </td>
                        <td className="mono">{formatLatency(latestLatencyById[monitor._id])}</td>
                        <td className="align-right">
                          <Link className="btn btn-secondary btn-sm" to={`/monitors/${monitor._id}`}>
                            Open
                          </Link>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="panel">
            <div className="panel-header">
              <h2>Recent incidents</h2>
              <Link className="panel-link" to="/incidents">View all</Link>
            </div>
            {incidents.length === 0 ? (
              <EmptyState
                title="No incidents recorded"
                description="Incidents are opened automatically when a monitor reaches its failure threshold."
              />
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Status</th>
                      <th>Monitor</th>
                      <th>Started</th>
                      <th>Last error</th>
                    </tr>
                  </thead>
                  <tbody>
                    {incidents.map((incident) => {
                      const mon = incident.monitorId;
                      return (
                        <tr key={incident._id} className={incident.status === 'open' ? 'row-incident-open' : ''}>
                          <td><IncidentStatusBadge status={incident.status} /></td>
                          <td>
                            {mon && mon._id ? (
                              <>
                                <Link className="monitor-name" to={`/monitors/${mon._id}`}>
                                  {mon.name}
                                </Link>
                                <div className="mono-muted truncate-url">{mon.url}</div>
                              </>
                            ) : (
                              <span className="muted">Deleted monitor</span>
                            )}
                          </td>
                          <td>{formatDateTime(incident.startedAt)}</td>
                          <td>{formatErrorLabel(incident.lastError)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      <MonitorFormModal
        open={addModalOpen}
        onSubmit={handleCreateMonitor}
        onClose={() => setAddModalOpen(false)}
      />
    </div>
  );
}
