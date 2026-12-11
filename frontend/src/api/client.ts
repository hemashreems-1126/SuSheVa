import axios, { AxiosError } from 'axios';
import { getDemoSession } from '../auth/demoAuth';
import {
  Alert,
  AlertStatsSummary,
  InvestigationCaseSummary,
  InvestigationCaseDetail,
  AuditLogRow,
  EvaluationMetric,
  InvestigatorFeedbackItem,
  EntityProfile,
} from '../types';

/**
 * API client.
 *
 * Honesty rules (a compliance tool must never pretend):
 *  - Server errors (4xx/5xx) are thrown with the server's message — never swallowed.
 *  - Write actions never fake success.
 *  - Only when the backend cannot be reached at all do read-only screens fall back to a
 *    snapshot exported from a real run of the system, and the app shows an "offline" banner.
 */

const getBaseUrl = () => {
  const metaEnv = (import.meta as any).env;
  if (metaEnv && metaEnv.VITE_API_BASE_URL) return metaEnv.VITE_API_BASE_URL;
  if (typeof window !== 'undefined' && window.location.hostname.includes('onrender.com')) {
    return 'https://sentinelgraph-backend-yeci.onrender.com/api';
  }
  return '/api';
};

// Free hosting tiers can take ~50s to wake up, so reads get a generous timeout.
const api = axios.create({ baseURL: getBaseUrl(), timeout: 60000, headers: { 'Content-Type': 'application/json' } });

// ---------------- admin token (optional; protects dataset reset and evaluation runs) ----------------
const ADMIN_KEY = 'sg.adminToken';
export const getAdminToken = (): string => {
  try { return sessionStorage.getItem(ADMIN_KEY) ?? ''; } catch { return ''; }
};
export const setAdminToken = (token: string) => {
  try { token ? sessionStorage.setItem(ADMIN_KEY, token) : sessionStorage.removeItem(ADMIN_KEY); } catch { /* storage blocked */ }
};
api.interceptors.request.use((config) => {
  const token = getAdminToken();
  if (token) config.headers.set('X-Admin-Token', token);
  const session = getDemoSession();
  if (session) {
    config.headers.set('X-User-Id', `${session.analystName} (${session.employeeId})`);
    config.headers.set('X-User-Role', session.role);
  }
  return config;
});

// ---------------- waking state (free hosting sleeps when idle) ----------------
let waking = false;
const wakeListeners = new Set<(waking: boolean) => void>();
const setWaking = (value: boolean) => {
  if (waking !== value) {
    waking = value;
    wakeListeners.forEach((l) => l(value));
  }
};
export const isWaking = () => waking;
export const subscribeWaking = (cb: (waking: boolean) => void) => {
  wakeListeners.add(cb);
  return () => {
    wakeListeners.delete(cb);
  };
};
const WAKE_BUDGET_MS = 180000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------- offline state ----------------
let offline = false;
const listeners = new Set<(offline: boolean) => void>();
const setOffline = (value: boolean) => {
  if (offline !== value) {
    offline = value;
    listeners.forEach((l) => l(value));
  }
};
export const isOffline = () => offline;
export const subscribeOffline = (cb: (offline: boolean) => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};

/** True when the API itself could not be reached: no HTTP response at all, or a gateway/proxy
 *  in front of it (Vite, nginx, Render) reporting that the backend is down or waking up. */
const isUnreachable = (err: unknown) => {
  const e = err as AxiosError;
  if (!e?.isAxiosError) return false;
  return !e.response || [502, 503, 504].includes(e.response.status);
}

/** Turns an axios error into an Error carrying the server's explanation. */
const toError = (err: unknown): Error => {
  const e = err as AxiosError<any>;
  if (e?.response) {
    const detail = e.response.data?.detail;
    const msg = typeof detail === 'string' ? detail : JSON.stringify(detail ?? e.response.statusText);
    return new Error(`${e.response.status}: ${msg}`);
  }
  if (isUnreachable(err)) return new Error('The SentinelGraph server cannot be reached. Read-only offline data is shown.');
  return err instanceof Error ? err : new Error(String(err));
};

// The snapshot (~2 MB) is only downloaded if the server is unreachable.
let snapshotPromise: Promise<Record<string, any>> | null = null;
const loadSnapshot = () => (snapshotPromise ??= import('./offlineSnapshot').then((m) => m.OFFLINE_SNAPSHOT));

async function read<T>(call: () => Promise<{ data: T }>, fallback: (snap: Record<string, any>) => T): Promise<T> {
  const started = Date.now();
  // While the server is waking up, keep retrying for up to 3 minutes before showing offline data.
  for (;;) {
    try {
      const res = await call();
      setWaking(false);
      setOffline(false);
      return res.data;
    } catch (err) {
      if (!isUnreachable(err)) {
        setWaking(false);
        throw toError(err);
      }
      if (offline || Date.now() - started > WAKE_BUDGET_MS) {
        setWaking(false);
        setOffline(true);
        return fallback(await loadSnapshot());
      }
      setWaking(true);
      await sleep(4000);
    }
  }
}

async function write<T>(call: () => Promise<{ data: T }>): Promise<T> {
  try {
    const res = await call();
    setOffline(false);
    return res.data;
  } catch (err) {
    if (isUnreachable(err)) setOffline(true);
    throw toError(err);
  }
}

export const apiClient = {
  // ---- AI automation (auto-investigation worker, LLM status, AI-vs-human share)
  getLinkedCases: (caseId: string) => write(() => api.get<any>(`/investigations/${encodeURIComponent(caseId)}/linked`)),
  getCaseCounts: () => write(() => api.get<any>('/investigations/counts/summary')),
  getAutomationStatus: () => write(() => api.get<any>('/automation/status')),
  getAiShare: (caseId?: string) => write(() => api.get<any>('/automation/ai-share', { params: caseId ? { case_id: caseId } : {} })),
  runAutomationNow: () => write(() => api.post<any>('/automation/run-now')),
  getCaseBriefing: (caseId: string, refresh = false) =>
    write(() => api.get<any>(`/investigations/${encodeURIComponent(caseId)}/briefing`, { params: { refresh }, timeout: 90000 })),
  getDisagreeSuggestions: (caseId: string) =>
    write(() => api.get<any>(`/investigations/${encodeURIComponent(caseId)}/disagree-suggestions`, { timeout: 90000 })),

  getHealth: () => read(() => api.get('/health', { timeout: 60000 }), (snap) => snap.health),

  getEntity: (entityId: string) => read(() => api.get<EntityProfile>(`/entities/${encodeURIComponent(entityId)}`), (snap) => {
    const entity = (snap.entities || {})[entityId];
    if (!entity) throw new Error('Entity Explorer is unavailable for this identifier in the offline snapshot. Reconnect to the backend to load ledger details.');
    return entity as EntityProfile;
  }),

  // Alerts
  getAlerts: (params?: { status?: string; severity?: string; alert_type?: string; split_type?: string; limit?: number; offset?: number }) =>
    read(
      () => api.get<Alert[]>('/alerts', { params }),
      (snap) => {
        let rows = snap.alerts as Alert[];
        if (params?.severity) rows = rows.filter((a) => a.severity === params.severity);
        if (params?.alert_type) rows = rows.filter((a) => a.alert_type === params.alert_type);
        if (params?.status) rows = rows.filter((a) => a.status === params.status);
        return rows;
      },
    ),
  getAlertStats: () => read(() => api.get<AlertStatsSummary>('/alerts/stats/summary'), (snap) => snap.stats as AlertStatsSummary),
  generateSyntheticAlerts: (num_customers = 200, num_transactions = 1500, seed = 42) =>
    write(() => api.post('/alerts/generate', { num_customers, num_transactions, seed, confirm_reset: true }, { timeout: 180000 })),
  prioritizeAlerts: (batch_size = 50) => write(() => api.post<Alert[]>('/alerts/prioritize', { batch_size })),

  // Investigations
  getInvestigations: (params?: { status?: string; decision?: string; risk_band?: string; planner_mode?: string; review?: 'pending' | 'done'; filing?: 'FILE_STR' | 'NO_FILE'; order?: 'newest' | 'urgency'; limit?: number; offset?: number }) =>
    read(() => api.get<InvestigationCaseSummary[]>('/investigations', { params }), (snap) => snap.cases as InvestigationCaseSummary[]),
  getInvestigationDetail: (caseId: string) =>
    read(
      () => api.get<InvestigationCaseDetail>(`/investigations/${caseId}`),
      (snap) => {
        const found = (snap.caseDetails as Record<string, InvestigationCaseDetail>)[caseId];
        if (!found) {
          throw new Error(`Case ${caseId} is not included in the offline snapshot.`);
        }
        return found;
      },
    ),
  startInvestigation: (alertId: string, plannerMode: 'static' | 'adaptive' = 'static') =>
    write(() => api.post<InvestigationCaseDetail>('/investigations/start', { alert_id: alertId, planner_mode: plannerMode }, { timeout: 180000 })),
  submitFeedback: (caseId: string, payload: { feedback_type: string; notes: string; adjusted_decision?: string; investigator_id?: string }) =>
    write(() => api.post<InvestigatorFeedbackItem>(`/investigations/${caseId}/feedback`, payload)),

  // Audit
  getAuditLogs: (params?: { case_id?: string; actor?: string; action_type?: string; limit?: number; offset?: number }) =>
    read(() => api.get<AuditLogRow[]>('/audit', { params }), (snap) => {
      let logs = snap.auditLogs as AuditLogRow[];
      if (params?.case_id) logs = logs.filter((l) => l.case_id === params.case_id);
      if (params?.actor) logs = logs.filter((l) => l.actor.startsWith(params.actor!));
      if (params?.action_type) logs = logs.filter((l) => l.action_type === params.action_type);
      return logs;
    }),
  verifyAuditChain: (caseId: string) =>
    read(() => api.get<{ case_id: string; valid: boolean; entries: number; head_hash?: string; reason?: string; unavailable?: boolean }>(`/audit/verify/${caseId}`),
      () => ({ case_id: caseId, valid: false, entries: 0, unavailable: true, reason: 'Offline: chain cannot be re-verified without the server.' })),

  // Evaluation
  getLatestEvaluation: () => read(() => api.get<EvaluationMetric>('/evaluation/latest', { timeout: 180000 }), (snap) => snap.evaluation as EvaluationMetric),
  getEvaluationHistory: () => read(() => api.get<EvaluationMetric[]>('/evaluation/history'), (snap) => [snap.evaluation as EvaluationMetric]),
  triggerEvaluation: (splitType = 'TEST', seed = 42, maxCases = 120) =>
    write(() => api.post<EvaluationMetric>('/evaluation/run', { split_type: splitType, seed, max_cases: maxCases }, { timeout: 300000 })),

  // Module A: Transactions & Ingestion
  getTransactions: (params?: {
    account_id?: string;
    txn_type?: string;
    institution?: string;
    source_dataset?: string;
    min_amount?: number;
    max_amount?: number;
    start_date?: string;
    end_date?: string;
    search?: string;
    limit?: number;
    offset?: number;
  }) => write(() => api.get<any>('/transactions', { params })),
  previewUpload: (file: File, institutionName = 'Susheva Bank', columnMapping?: Record<string, string>) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('institution_name', institutionName);
    if (columnMapping) fd.append('column_mapping_json', JSON.stringify(columnMapping));
    return write(() => api.post<any>('/ingestion/preview', fd, { headers: { 'Content-Type': 'multipart/form-data' } }));
  },
  importUpload: (file: File, institutionName = 'Susheva Bank', columnMapping?: Record<string, string>) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('institution_name', institutionName);
    if (columnMapping) fd.append('column_mapping_json', JSON.stringify(columnMapping));
    return write(() => api.post<any>('/ingestion/import', fd, { headers: { 'Content-Type': 'multipart/form-data' } }));
  },
  getIngestionBatches: () => write(() => api.get<any[]>('/ingestion/batches')),
  syncSyntheticConnector: () => write(() => api.post<any>('/ingestion/connector/sync')),

  // Modules B, C, D, E, F, G, H, I: Financial Intelligence
  reconstructFundFlow: (payload: {
    origin_txn_id?: string;
    account_id?: string;
    max_hops?: number;
    time_window_hours?: number;
    allocation_method?: 'PROPORTIONAL' | 'FIFO';
    min_amount?: number;
  }) => write(() => api.post<any>('/intelligence/fund-flow', payload)),
  getInteractiveGraph: (params?: {
    account_id?: string;
    max_hops?: number;
    min_amount?: number;
    start_date?: string;
    end_date?: string;
    institution?: string;
    risk_tier?: string;
    max_nodes?: number;
  }) => write(() => api.get<any>('/intelligence/graph', { params })),
  getCircularFlows: (params?: { account_id?: string; max_hops?: number; window_hours?: number; limit?: number }) =>
    write(() => api.get<any>('/intelligence/cycles', { params })),
  getTimeline: (params?: { case_id?: string; account_id?: string; start_date?: string; end_date?: string; event_type?: string }) =>
    write(() => api.get<any>('/intelligence/timeline', { params })),
  getAccountRisk: (accountId: string) => write(() => api.get<any>(`/intelligence/risk/${encodeURIComponent(accountId)}`)),
  getRiskLeaderboard: (limit = 25, weights?: Record<string, number>) =>
    weights
      ? write(() => api.post<any>('/intelligence/risk-leaderboard', { limit, weights }))
      : write(() => api.get<any>('/intelligence/risk-leaderboard', { params: { limit } })),
  scanAnomalies: (payload: { contamination?: number; z_threshold?: number; limit?: number }) =>
    write(() => api.post<any>('/intelligence/anomalies/scan', payload)),
  getHiddenNetworks: (minComponentSize = 3, topK = 12) =>
    write(() => api.get<any>('/intelligence/hidden-networks', { params: { min_component_size: minComponentSize, top_k: topK } })),
  getCrossCase: (params?: { account_query?: string; min_shared_cases?: number }) =>
    write(() => api.get<any>('/intelligence/cross-case', { params })),

  // Module J: Grounded NL Assistant
  queryAssistant: (payload: { question: string; case_id?: string; session_id?: string }) =>
    write(() => api.post<any>('/assistant/query', payload)),
  getAssistantHistory: (caseId?: string, sessionId = 'default') =>
    write(() => api.get<any[]>('/assistant/history', { params: { case_id: caseId, session_id: sessionId } })),

  // Modules K & P: Reports & AML/FIU Internal Workflow
  getCaseDossier: (caseId: string) => write(() => api.get<any>(`/reports/${encodeURIComponent(caseId)}/dossier`)),
  downloadCaseReport: async (caseId: string, format: 'pdf' | 'csv' | 'xlsx' | 'json') => {
    const res = await api.get(`/reports/${encodeURIComponent(caseId)}/export`, {
      params: { format },
      responseType: 'blob',
    });
    const url = URL.createObjectURL(res.data);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SUSHEVA_DOSSIER_${caseId}.${format}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  },
  updateFiuWorkflow: (caseId: string, status: string, notes = '') =>
    write(() => api.post<any>(`/reports/${encodeURIComponent(caseId)}/fiu-workflow`, { status, notes })),

  // Module L: Digital Evidence Vault
  listEvidence: (params?: { case_id?: string; account_id?: string; txn_id?: string }) =>
    write(() => api.get<any[]>('/evidence', { params })),
  uploadEvidence: (payload: { file: File; case_id?: string; account_id?: string; txn_id?: string; description?: string; tags?: string }) => {
    const fd = new FormData();
    fd.append('file', payload.file);
    if (payload.case_id) fd.append('case_id', payload.case_id);
    if (payload.account_id) fd.append('account_id', payload.account_id);
    if (payload.txn_id) fd.append('txn_id', payload.txn_id);
    if (payload.description) fd.append('description', payload.description);
    if (payload.tags) fd.append('tags', payload.tags);
    return write(() => api.post<any>('/evidence/upload', fd, { headers: { 'Content-Type': 'multipart/form-data' } }));
  },
  getEvidenceHistory: (evidenceId: string) =>
    write(() => api.get<any>(`/evidence/${encodeURIComponent(evidenceId)}/history`)),
  downloadEvidence: async (evidenceId: string, filename: string) => {
    const res = await api.get(`/evidence/${encodeURIComponent(evidenceId)}/download`, { responseType: 'blob' });
    const url = URL.createObjectURL(res.data);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  },

  // Modules M & O: Case Workspace & Collaboration
  createManualCase: (payload: {
    title: string;
    priority?: string;
    assigned_to?: string;
    complaint_ref?: string;
    reported_loss_amount?: string;
    origin_txn_id?: string;
    subject_account_id?: string;
    subject_name?: string;
    notes?: string;
  }) => write(() => api.post<any>('/workspace/cases', payload)),
  updateCaseMetadata: (caseId: string, payload: Record<string, any>) =>
    write(() => api.patch<any>(`/workspace/cases/${encodeURIComponent(caseId)}`, payload)),
  getCaseTasks: (caseId: string) => write(() => api.get<any[]>(`/workspace/cases/${encodeURIComponent(caseId)}/tasks`)),
  createCaseTask: (caseId: string, payload: { title: string; description?: string; assigned_to?: string; priority?: string; due_date?: string }) =>
    write(() => api.post<any>(`/workspace/cases/${encodeURIComponent(caseId)}/tasks`, payload)),
  updateCaseTask: (taskId: number, payload: { status?: string; assigned_to?: string; priority?: string }) =>
    write(() => api.patch<any>(`/workspace/tasks/${taskId}`, payload)),
  getCaseComments: (caseId: string) => write(() => api.get<any[]>(`/workspace/cases/${encodeURIComponent(caseId)}/comments`)),
  createCaseComment: (caseId: string, payload: { body: string; comment_type?: string; linked_txn_id?: string; linked_account_id?: string }) =>
    write(() => api.post<any>(`/workspace/cases/${encodeURIComponent(caseId)}/comments`, payload)),
  getCaseActivity: (caseId: string) => write(() => api.get<any>(`/workspace/cases/${encodeURIComponent(caseId)}/activity`)),

};
