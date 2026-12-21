import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { SidebarLayout } from './components/SidebarLayout.jsx';
import { DashboardPage } from './pages/DashboardPage.jsx';
import { MonitorsPage } from './pages/MonitorsPage.jsx';
import { MonitorDetailPage } from './pages/MonitorDetailPage.jsx';
import { IncidentsPage } from './pages/IncidentsPage.jsx';

function NotFoundPage() {
  return (
    <div className="page">
      <section className="panel">
        <div className="empty-state">
          <h3>Page not found</h3>
          <p>The page you requested does not exist.</p>
          <div className="empty-state-action">
            <Link className="btn btn-primary" to="/dashboard">Back to dashboard</Link>
          </div>
        </div>
      </section>
    </div>
  );
}

export default function App() {
  return (
    <SidebarLayout>
      <Routes>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/monitors" element={<MonitorsPage />} />
        <Route path="/monitors/:monitorId" element={<MonitorDetailPage />} />
        <Route path="/incidents" element={<IncidentsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </SidebarLayout>
  );
}
