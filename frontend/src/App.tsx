import React, { useState } from 'react';
import { BrowserRouter, Routes, Route, Link } from 'react-router-dom';
import { Layout } from './components/Layout';
import { Dashboard } from './pages/Dashboard';
import { AlertsPage } from './pages/AlertsPage';
import { InvestigationsPage } from './pages/InvestigationsPage';
import { InvestigationDetailPage } from './pages/InvestigationDetailPage';
import { AuditLogPage } from './pages/AuditLogPage';
import { EvaluationPage } from './pages/EvaluationPage';
import { AdminPage } from './pages/AdminPage';
import { EntityExplorerPage } from './pages/EntityExplorerPage';
import { TransactionExplorerPage } from './pages/TransactionExplorerPage';
import { FundFlowPage } from './pages/FundFlowPage';
import { NetworkIntelligencePage } from './pages/NetworkIntelligencePage';
import { RiskAnomalyPage } from './pages/RiskAnomalyPage';
import { CrossCasePage } from './pages/CrossCasePage';
import { AssistantPage } from './pages/AssistantPage';
import { EvidenceVaultPage } from './pages/EvidenceVaultPage';
import { FundRecoveryPage } from './pages/FundRecoveryPage';
import { ReportsPage } from './pages/ReportsPage';
import { LoginPage } from './pages/LoginPage';
import { clearDemoSession, DemoSession, getDemoSession } from './auth/demoAuth';

const NotFound: React.FC = () => (
  <div className="p-8 brutal-card text-center max-w-md mx-auto mt-10 space-y-4">
    <h1 className="text-lg font-display font-bold uppercase">404 — Page not found</h1>
    <p className="text-xs font-mono">The requested route does not exist in the Susheva Bank workbench.</p>
    <Link
      to="/"
      className="inline-block px-5 py-2 bg-black text-white text-xs font-mono font-bold uppercase brutal-btn hover:bg-white hover:text-black"
    >
      Back to Overview
    </Link>
  </div>
);

export const App: React.FC = () => {
  const [session, setSession] = useState<DemoSession | null>(() => getDemoSession());

  const handleLogout = () => {
    clearDemoSession();
    setSession(null);
  };

  if (!session) {
    return <LoginPage onLogin={setSession} />;
  }

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Layout session={session} onLogout={handleLogout} />}>
          <Route index element={<Dashboard />} />
          <Route path="investigations" element={<InvestigationsPage />} />
          <Route path="investigations/:caseId" element={<InvestigationDetailPage />} />
          <Route path="alerts" element={<AlertsPage />} />
          <Route path="transactions" element={<TransactionExplorerPage />} />
          <Route path="fund-flow" element={<FundFlowPage />} />
          <Route path="network" element={<NetworkIntelligencePage />} />
          <Route path="risk-anomalies" element={<RiskAnomalyPage />} />
          <Route path="cross-case" element={<CrossCasePage />} />
          <Route path="assistant" element={<AssistantPage />} />
          <Route path="evidence" element={<EvidenceVaultPage />} />
          <Route path="recovery" element={<FundRecoveryPage />} />
          <Route path="reports" element={<ReportsPage />} />
          <Route path="entities" element={<EntityExplorerPage />} />
          <Route path="entities/:entityId" element={<EntityExplorerPage />} />
          <Route path="audit" element={<AuditLogPage />} />
          <Route path="evaluation" element={<EvaluationPage />} />
          <Route path="admin" element={<AdminPage />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
};

export default App;
