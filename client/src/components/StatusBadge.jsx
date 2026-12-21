const STATE_CONFIG = {
  up: { label: 'Operational', className: 'badge badge-up' },
  down: { label: 'Down', className: 'badge badge-down' },
  unknown: { label: 'Unknown', className: 'badge badge-unknown' },
};

export function MonitorStateBadge({ state }) {
  const cfg = STATE_CONFIG[state] || STATE_CONFIG.unknown;
  return (
    <span className={cfg.className}>
      <span className="badge-dot" aria-hidden="true" />
      {cfg.label}
    </span>
  );
}

export function IncidentStatusBadge({ status }) {
  const isOpen = status === 'open';
  return (
    <span className={isOpen ? 'badge badge-open' : 'badge badge-resolved'}>
      <span className="badge-dot" aria-hidden="true" />
      {isOpen ? 'Open' : 'Resolved'}
    </span>
  );
}

export function ActiveBadge({ isActive }) {
  return (
    <span className={isActive ? 'pill pill-active' : 'pill pill-paused'}>
      {isActive ? 'Active' : 'Paused'}
    </span>
  );
}

export function CheckResultBadge({ ok }) {
  return (
    <span className={ok ? 'badge badge-up' : 'badge badge-down'}>
      <span className="badge-dot" aria-hidden="true" />
      {ok ? 'Success' : 'Failure'}
    </span>
  );
}
