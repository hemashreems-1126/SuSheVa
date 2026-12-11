import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { Search, RefreshCw, Play } from 'lucide-react';
import { apiClient, isOffline, subscribeOffline } from '../api/client';
import { Alert } from '../types';
import { RiskBadge } from '../components/RiskBadge';
import { ALERT_TYPE_LABEL, alertTypeLabel, getPlannerMode } from '../labels';
import { InvestigationCaseSummary } from '../types';

const STATUS_STYLE: Record<string, string> = {
  PENDING: 'border-dashed border-black bg-white text-black',
  TRIAGED: 'border-black bg-white text-black',
  INVESTIGATING: 'border-black bg-white text-black font-bold',
  ESCALATED: 'border-black bg-black text-white font-bold',
  CLOSED: 'border-black bg-white text-black',
};

/** Raw alerts from monitoring, styled in pure B&W rounded neo-brutalism. */
export const AlertsPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [investigatingId, setInvestigatingId] = useState<string | null>(null);
  const [severityFilter, setSeverityFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [search, setSearch] = useState(() => searchParams.get('search') || '');
  const [statusFilter, setStatusFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [cases, setCases] = useState<InvestigationCaseSummary[]>([]);
  const [offline, setOffline] = useState(isOffline());

  useEffect(() => subscribeOffline(setOffline), []);

  const fetchAlerts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [alertRows, caseRows] = await Promise.all([apiClient.getAlerts({
          severity: severityFilter || undefined,
          alert_type: typeFilter || undefined,
          status: statusFilter || undefined,
          limit: 100,
        }), apiClient.getInvestigations({ limit: 200 })]);
      setAlerts(alertRows);
      setCases(caseRows);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [severityFilter, typeFilter, statusFilter]);

  useEffect(() => {
    fetchAlerts();
  }, [fetchAlerts]);

  const investigate = async (alertId: string) => {
    setInvestigatingId(alertId);
    setActionError(null);
    try {
      const res = await apiClient.startInvestigation(alertId, getPlannerMode());
      navigate(`/investigations/${res.case_id}`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
      setInvestigatingId(null);
    }
  };

  const q = search.trim().toLowerCase();
  const shown = alerts.filter(
    (a) =>
      !q ||
      [a.alert_id, a.entity_id, a.trigger_reason, alertTypeLabel(a.alert_type)].some((v) =>
        v.toLowerCase().includes(q),
      ),
  ).filter((a) => (!fromDate || a.created_at.slice(0, 10) >= fromDate) && (!toDate || a.created_at.slice(0, 10) <= toDate));

  const caseForAlert = (alertId: string) => cases.find((c) => c.alert_id === alertId);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b-2 border-dashed border-black">
        <div>
          <span className="inline-block font-mono text-[10px] font-bold uppercase tracking-widest px-3 py-0.5 rounded-full border-2 border-black bg-white mb-1.5">
            SUSHEVA BANK · TRANSACTION MONITORING
          </span>
          <h1 className="font-display text-2xl font-bold uppercase tracking-tight">Alerts</h1>
          <p className="font-mono text-xs mt-1">
            INDIA AML RULES + ISOLATION FOREST · SELECT AN ALERT TO INVESTIGATE
          </p>
        </div>
        <button
          type="button"
          onClick={fetchAlerts}
          disabled={loading}
          className="self-start sm:self-auto px-4 py-2 bg-white text-black font-mono text-xs font-bold uppercase brutal-btn hover:bg-black hover:text-white inline-flex items-center gap-1.5"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {(error || actionError) && (
        <div className="px-5 py-3 rounded-full border-2 border-black bg-black text-white font-mono text-xs flex items-center justify-between gap-3">
          <span>
            <strong>[{actionError ? 'INVESTIGATION FAILED' : 'LOAD ERROR'}]</strong> {actionError || error}
          </span>
          {error && (
            <button
              type="button"
              onClick={fetchAlerts}
              className="px-3.5 py-1 rounded-full border border-white bg-white text-black font-bold uppercase"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {/* Pill Filter Bar */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="flex-1 min-w-[220px] relative">
          <Search className="h-4 w-4 text-black absolute left-4 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Filter by account ID, alert ID, pattern, or trigger reason…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 rounded-full bg-white border-2 border-black font-mono text-xs text-black focus:outline-none focus:shadow-brutal-sm"
          />
        </div>
        <select
          aria-label="Filter by severity"
          value={severityFilter}
          onChange={(e) => setSeverityFilter(e.target.value)}
          className="px-4 py-2.5 rounded-full bg-white border-2 border-black font-mono text-xs font-bold uppercase text-black focus:outline-none focus:shadow-brutal-sm"
        >
          <option value="">All severities</option>
          <option value="CRITICAL">Critical</option>
          <option value="HIGH">High</option>
          <option value="MEDIUM">Medium</option>
          <option value="LOW">Low</option>
        </select>
        <select aria-label="Filter by alert status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-4 py-2.5 rounded-full bg-white border-2 border-black font-mono text-xs font-bold uppercase">
          <option value="">All statuses</option><option value="PENDING">Pending</option><option value="TRIAGED">Triaged</option><option value="INVESTIGATING">Investigating</option><option value="ESCALATED">Escalated</option><option value="CLOSED">Closed</option>
        </select>
        <label className="flex items-center gap-2 rounded-full border-2 border-black px-3 py-2 font-mono text-[10px] uppercase">From<input aria-label="Alerts from date" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="bg-transparent text-xs"/></label>
        <label className="flex items-center gap-2 rounded-full border-2 border-black px-3 py-2 font-mono text-[10px] uppercase">To<input aria-label="Alerts to date" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="bg-transparent text-xs"/></label>
        <select
          aria-label="Filter by detection pattern"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="px-4 py-2.5 rounded-full bg-white border-2 border-black font-mono text-xs font-bold uppercase text-black focus:outline-none focus:shadow-brutal-sm"
        >
          <option value="">All patterns</option>
          {Object.entries(ALERT_TYPE_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="brutal-card overflow-hidden">
        {loading ? (
          <div className="p-10 text-center font-mono text-xs">LOADING ALERTS…</div>
        ) : shown.length === 0 ? (
          <div className="p-10 text-center font-mono text-xs">NO ALERTS MATCH THE CURRENT FILTERS.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b-2 border-black bg-black text-white font-mono uppercase tracking-wider text-[11px]">
                  <th className="py-3 px-5 font-bold">Pattern</th>
                  <th className="py-3 px-4 font-bold">Trigger summary</th>
                  <th className="py-3 px-4 font-bold">Entity</th>
                  <th className="py-3 px-4 font-bold">Severity</th>
                  <th className="py-3 px-4 font-bold">Status</th>
                  <th className="py-3 px-4 font-bold">Related case</th>
                  <th className="py-3 px-5 text-right font-bold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y-2 divide-black">
                {shown.map((a) => {
                  const relatedCase = caseForAlert(a.alert_id);
                  return (
                  <tr key={a.id} className="bg-white hover:bg-black/5 transition-colors">
                    <td className="py-3.5 px-5 whitespace-nowrap">
                      <div className="font-display font-bold">{alertTypeLabel(a.alert_type)}</div>
                      <div className="font-mono text-[11px]">{a.alert_id}</div>
                    </td>
                    <td className="py-3.5 px-4 max-w-md leading-snug" title={a.trigger_reason}>
                      <span className="line-clamp-2">{a.trigger_reason}</span>
                    </td>
                    <td className="py-3.5 px-4 font-mono font-bold whitespace-nowrap">{a.entity_type === 'ACCOUNT' || a.entity_type === 'CUSTOMER' ? <Link to={`/entities/${encodeURIComponent(a.entity_id)}`} className="underline">{a.entity_id}</Link> : a.entity_id}</td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <RiskBadge band={a.severity} score={a.raw_score} size="sm" />
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span
                        className={`inline-block px-2.5 py-0.5 rounded-full border text-[10px] font-mono uppercase ${
                          STATUS_STYLE[a.status] || 'border-black bg-white text-black'
                        }`}
                      >
                        {a.status}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">{relatedCase ? <button type="button" onClick={() => navigate(`/investigations/${relatedCase.case_id}`)} className="font-mono font-bold underline">{relatedCase.case_id}</button> : <span className="font-mono text-[10px]">Not investigated</span>}</td>
                    <td className="py-3.5 px-5 text-right whitespace-nowrap">
                      {relatedCase ? <button type="button" onClick={() => navigate(`/investigations/${relatedCase.case_id}`)} className="px-3.5 py-1.5 bg-white text-black font-mono text-[11px] font-bold uppercase border-2 border-black rounded-full hover:bg-black hover:text-white">Open case</button> : <button
                        type="button"
                        onClick={() => investigate(a.alert_id)}
                        disabled={investigatingId !== null || offline}
                        title={offline ? 'Unavailable in offline snapshot mode' : 'Run investigation'}
                        className="px-3.5 py-1.5 bg-black text-white font-mono text-[11px] font-bold uppercase brutal-btn hover:bg-white hover:text-black disabled:opacity-40 inline-flex items-center gap-1.5"
                      >
                        <Play className="h-3 w-3 fill-current" />
                        {investigatingId === a.alert_id ? 'Running…' : 'Investigate'}
                      </button>}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
