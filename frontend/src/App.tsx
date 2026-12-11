import React, { useState } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes, useParams } from 'react-router-dom';
import { Layout } from './components/Layout';
import { Dashboard } from './pages/Dashboard';
import { AlertsPage } from './pages/AlertsPage';
import { CasesPage } from './pages/CasesPage';
import { CaseWorkspacePage } from './pages/CaseWorkspacePage';
import { AuditLogPage } from './pages/AuditLogPage';
import { EvaluationPage } from './pages/EvaluationPage';
import { AdminPage } from './pages/AdminPage';
import { SearchPage } from './pages/SearchPage';
import { ReportsPage } from './pages/ReportsPage';
import { LoginPage } from './pages/LoginPage';
import { clearDemoSession, DemoSession, getDemoSession } from './auth/demoAuth';

const NotFound: React.FC = () => (
  <div className="card card-pad mx-auto mt-10 max-w-md space-y-3 text-center">
    <h1 className="text-lg font-semibold">Page not found</h1>
    <p className="text-sm text-slate-600">This page doesn't exist in the Susheva Bank workbench.</p>
    <Link to="/" className="btn-primary">Back to Overview</Link>
  </div>
);

/** Old links (from the 17-page version) still work: each one goes to where that feature lives now. */
const LegacyCaseRedirect: React.FC = () => {
  const { caseId } = useParams();
  return <Navigate to={`/cases/${caseId}`} replace />;
};
const LegacyEntityRedirect: React.FC = () => {
  const { entityId } = useParams();
  return <Navigate to={`/search?q=${encodeURIComponent(entityId || '')}`} replace />;
};

export const App: React.FC = () => {
  const [session, setSession] = useState<DemoSession | null>(() => getDemoSession());

  const handleLogout = () => {
    clearDemoSession();
    setSession(null);
  };

  if (!session) return <LoginPage onLogin={setSession} />;

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Layout session={session} onLogout={handleLogout} />}>
          <Route index element={<Dashboard />} />
          <Route path="cases" element={<CasesPage />} />
          <Route path="cases/:caseId" element={<CaseWorkspacePage />} />
          <Route path="alerts" element={<AlertsPage />} />
          <Route path="search" element={<SearchPage />} />
          <Route path="reports" element={<ReportsPage />} />
          <Route path="audit" element={<AuditLogPage />} />
          <Route path="evaluation" element={<EvaluationPage />} />
          <Route path="demo" element={<AdminPage />} />

          {/* Redirects from the old 17-item navigation */}
          <Route path="investigations" element={<Navigate to="/cases" replace />} />
          <Route path="investigations/:caseId" element={<LegacyCaseRedirect />} />
          <Route path="entities" element={<Navigate to="/search" replace />} />
          <Route path="entities/:entityId" element={<LegacyEntityRedirect />} />
          <Route path="transactions" element={<Navigate to="/search?tab=transactions" replace />} />
          <Route path="risk-anomalies" element={<Navigate to="/evaluation#models" replace />} />
          <Route path="admin" element={<Navigate to="/demo" replace />} />
          {['fund-flow', 'network', 'cross-case', 'evidence', 'assistant', 'recovery'].map((p) => (
            <Route key={p} path={p} element={<Navigate to="/cases" replace />} />
          ))}
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
};

export default App;
