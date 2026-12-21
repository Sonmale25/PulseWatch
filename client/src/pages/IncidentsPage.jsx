import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { listIncidents } from '../services/api.js';
import {
  formatDateTime,
  formatDuration,
  formatErrorLabel,
} from '../utils/format.js';
import { IncidentStatusBadge } from '../components/StatusBadge.jsx';
import { EmptyState, ErrorBanner, LoadingState } from '../components/StateViews.jsx';

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'open', label: 'Open' },
  { key: 'resolved', label: 'Resolved' },
];

export function IncidentsPage() {
  const [filter, setFilter] = useState('all');
  const [incidents, setIncidents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);

  const loadIncidents = useCallback(async ({ silent = false } = {}) => {
    if (silent) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    try {
      const data = await listIncidents(filter === 'all' ? undefined : filter);
      setIncidents(Array.isArray(data) ? data : []);
      setError(null);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [filter]);

  useEffect(() => {
    loadIncidents();
  }, [loadIncidents]);

  const emptyTitle =
    filter === 'open'
      ? 'No open incidents'
      : filter === 'resolved'
        ? 'No resolved incidents'
        : 'No incidents recorded';

  const emptyDescription =
    filter === 'open'
      ? 'All monitored endpoints are currently without active incidents.'
      : filter === 'resolved'
        ? 'Resolved downtime incidents will appear here once monitors recover.'
        : 'PulseWatch automatically opens an incident when a monitor reaches its failure threshold.';

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Incidents</h1>
          <p className="page-subtitle">Track active outages and review resolved downtime history.</p>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => loadIncidents({ silent: true })}
            disabled={loading || refreshing}
          >
            {refreshing ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>
      </div>

      <ErrorBanner error={error} onRetry={() => loadIncidents()} />

      <section className="panel">
        <div className="toolbar">
          <div className="filter-group" role="group" aria-label="Filter incidents by status">
            {FILTERS.map((item) => (
              <button
                key={item.key}
                type="button"
                className={`filter-btn ${filter === item.key ? 'active' : ''}`}
                onClick={() => setFilter(item.key)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <span className="panel-count">
            {loading ? '' : `${incidents.length} ${incidents.length === 1 ? 'incident' : 'incidents'}`}
          </span>
        </div>

        {loading ? (
          <LoadingState message="Loading incidents..." />
        ) : incidents.length === 0 ? (
          <EmptyState title={emptyTitle} description={emptyDescription} />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Status</th>
                  <th>Monitor</th>
                  <th>Started</th>
                  <th>Resolved</th>
                  <th>Duration</th>
                  <th>Last error</th>
                </tr>
              </thead>
              <tbody>
                {incidents.map((incident) => {
                  const mon = incident.monitorId;
                  const isOpen = incident.status === 'open';
                  return (
                    <tr key={incident._id} className={isOpen ? 'row-incident-open' : ''}>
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
                      <td>{isOpen ? 'Ongoing' : formatDateTime(incident.resolvedAt)}</td>
                      <td className="mono">{isOpen ? '—' : formatDuration(incident.durationMs)}</td>
                      <td>{formatErrorLabel(incident.lastError)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
