import { useState } from 'react';
import { NavLink } from 'react-router-dom';

function NavIcon({ name }) {
  if (name === 'dashboard') {
    return (
      <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="3" width="6" height="6" rx="1.5" />
        <rect x="11" y="3" width="6" height="6" rx="1.5" />
        <rect x="3" y="11" width="6" height="6" rx="1.5" />
        <rect x="11" y="11" width="6" height="6" rx="1.5" />
      </svg>
    );
  }
  if (name === 'monitors') {
    return (
      <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <polyline points="2,10 6,10 8.5,4 11.5,16 14,10 18,10" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10 3L2.5 16h15L10 3z" />
      <line x1="10" y1="8.5" x2="10" y2="12" />
      <circle cx="10" cy="14" r="0.6" fill="currentColor" stroke="none" />
    </svg>
  );
}

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: 'dashboard' },
  { to: '/monitors', label: 'Monitors', icon: 'monitors' },
  { to: '/incidents', label: 'Incidents', icon: 'incidents' },
];

export function SidebarLayout({ children }) {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className="layout">
      <header className="mobile-header">
        <NavLink className="brand brand-dark" to="/dashboard" onClick={() => setMenuOpen(false)}>
          <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
          <span>pulse<span className="brand-light">watch</span></span>
        </NavLink>
        <button
          type="button"
          className="menu-toggle"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-expanded={menuOpen}
          aria-label="Toggle navigation menu"
        >
          <span />
          <span />
          <span />
        </button>
      </header>

      {menuOpen && (
        <div
          className="sidebar-backdrop"
          onClick={() => setMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside className={`sidebar ${menuOpen ? 'sidebar-open' : ''}`}>
        <div className="sidebar-brand">
          <NavLink className="brand brand-dark" to="/dashboard" onClick={() => setMenuOpen(false)}>
            <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
            <span>pulse<span className="brand-light">watch</span></span>
          </NavLink>
        </div>

        <nav className="sidebar-nav" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={() => setMenuOpen(false)}
              className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
            >
              <NavIcon name={item.icon} />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-note">PulseWatch</div>
          <div className="sidebar-subnote">Endpoint uptime monitoring</div>
        </div>
      </aside>

      <main className="main-content">{children}</main>
    </div>
  );
}
