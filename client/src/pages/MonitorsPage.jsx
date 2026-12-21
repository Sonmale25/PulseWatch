import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  createMonitor,
  deleteMonitor,
  listMonitors,
  updateMonitor,
} from '../services/api.js';
import {
  formatDateTime,
  formatInterval,
  formatRelativeTime,
} from '../utils/format.js';
import { ActiveBadge, MonitorStateBadge } from '../components/StatusBadge.jsx';
import { EmptyState, ErrorBanner, LoadingState } from '../components/StateViews.jsx';
import { MonitorFormModal } from '../components/MonitorFormModal.jsx';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';

export function MonitorsPage() {
  const [monitors, setMonitors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [search, setSearch] = useState('');
  const [stateFilter, setStateFilter] = useState('all');

  const [formOpen, setFormOpen] = useState(false);
  const [editingMonitor, setEditingMonitor] = useState(null);

  const [deletingMonitor, setDeletingMonitor] = useState(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [deleteError, setDeleteError] = useState(null);

  const loadMonitors = useCallback(async ({ silent = false } = {}) => {
    if (silent) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    try {
      const data = await listMonitors();
      setMonitors(Array.isArray(data) ? data : []);
      setError(null);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadMonitors();
  }, [loadMonitors]);

  const filteredMonitors = useMemo(() => {
    const query = search.trim().toLowerCase();
    return monitors.filter((m) => {
      if (stateFilter !== 'all' && m.state !== stateFilter) return false;
      if (!query) return true;
      return (
        (m.name || '').toLowerCase().includes(query)
        || (m.url || '').toLowerCase().includes(query)
      );
    });
  }, [monitors, search, stateFilter]);

  function openCreate() {
    setEditingMonitor(null);
    setFormOpen(true);
  }

  function openEdit(monitor) {
    setEditingMonitor(monitor);
    setFormOpen(true);
  }

  async function handleFormSubmit(payload) {
    if (editingMonitor) {
      await updateMonitor(editingMonitor._id, payload);
    } else {
      await createMonitor(payload);
    }
    await loadMonitors({ silent: true });
  }

  function openDelete(monitor) {
    setDeleteError(null);
    setDeletingMonitor(monitor);
  }

  async function handleConfirmDelete() {
    if (!deletingMonitor || deletingBusy) return;
    setDeletingBusy(true);
    setDeleteError(null);
    try {
      await deleteMonitor(deletingMonitor._id);
      setDeletingMonitor(null);
      await loadMonitors({ silent: true });
    } catch (err) {
      setDeleteError(err.message || 'Failed to delete monitor.');
    } finally {
      setDeletingBusy(false);
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Monitors</h1>
          <p className="page-subtitle">Manage endpoints, intervals, thresholds, and active status.</p>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => loadMonitors({ silent: true })}
            disabled={loading || refreshing}
          >
            {refreshing ? 'Refreshing...' : 'Refresh'}
          </button>
          <button type="button" className="btn btn-primary" onClick={openCreate}>
            + Add monitor
          </button>
        </div>
      </div>

      <ErrorBanner error={error} onRetry={() => loadMonitors()} />

      <section className="panel">
        <div className="toolbar">
          <input
            type="search"
            className="search-input"
            placeholder="Search by monitor name or URL..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search monitors"
          />
          <div className="filter-group" role="group" aria-label="Filter by status">
            {['all', 'up', 'down', 'unknown'].map((status) => (
              <button
                key={status}
                type="button"
                className={`filter-btn ${stateFilter === status ? 'active' : ''}`}
                onClick={() => setStateFilter(status)}
              >
                {status === 'all' ? 'All' : status === 'up' ? 'Up' : status === 'down' ? 'Down' : 'Unknown'}
              </button>
            ))}
          </div>
        </div>

        {loading && monitors.length === 0 ? (
          <LoadingState message="Loading monitors..." />
        ) : monitors.length === 0 ? (
          <EmptyState
            title="No monitors configured"
            description="Create your first monitor to begin checking endpoint availability."
            action={(
              <button type="button" className="btn btn-primary" onClick={openCreate}>
                + Add monitor
              </button>
            )}
          />
        ) : filteredMonitors.length === 0 ? (
          <EmptyState
            title="No matching monitors"
            description="Try adjusting your search query or status filter."
            action={(
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setSearch('');
                  setStateFilter('all');
                }}
              >
                Clear filters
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
                  <th>Config</th>
                  <th>Schedule</th>
                  <th>Last checked</th>
                  <th className="align-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredMonitors.map((monitor) => (
                  <tr key={monitor._id}>
                    <td>
                      <MonitorStateBadge state={monitor.state} />
                    </td>
                    <td>
                      <Link className="monitor-name" to={`/monitors/${monitor._id}`}>
                        {monitor.name}
                      </Link>
                      <div className="mono-muted truncate-url">{monitor.url}</div>
                    </td>
                    <td>
                      <span className="mono-tag">{monitor.method}</span>{' '}
                      <span className="muted">{formatInterval(monitor.intervalSec)}</span>{' '}
                      <span className="muted">· HTTP {monitor.expectedStatus}</span>
                    </td>
                    <td>
                      <ActiveBadge isActive={monitor.isActive} />
                    </td>
                    <td title={formatDateTime(monitor.lastCheckedAt)}>
                      {formatRelativeTime(monitor.lastCheckedAt)}
                    </td>
                    <td className="align-right">
                      <div className="row-actions">
                        <Link className="btn btn-secondary btn-sm" to={`/monitors/${monitor._id}`}>
                          Details
                        </Link>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => openEdit(monitor)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger-ghost btn-sm"
                          onClick={() => openDelete(monitor)}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <MonitorFormModal
        open={formOpen}
        monitor={editingMonitor}
        onSubmit={handleFormSubmit}
        onClose={() => setFormOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(deletingMonitor)}
        title="Delete monitor"
        message={
          deletingMonitor
            ? `Delete "${deletingMonitor.name}"? All associated check history and incidents will be permanently removed.`
            : ''
        }
        confirmLabel="Delete monitor"
        busy={deletingBusy}
        error={deleteError}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeletingMonitor(null)}
      />
    </div>
  );
}
