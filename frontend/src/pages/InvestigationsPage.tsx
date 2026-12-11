import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, ChevronRight, RefreshCw, ArrowRight, Plus } from 'lucide-react';
import { apiClient } from '../api/client';
import { InvestigationCaseSummary } from '../types';
import { FilingBadge } from '../components/FilingBadge';
import { REVIEW_LABEL, byReviewOrder, formatDateTime } from '../labels';

/** The analyst's inbox: most urgent first, pure B&W rounded neo-brutalism. */
export const InvestigationsPage: React.FC = () => {
  const navigate = useNavigate();
  const [cases, setCases] = useState<InvestigationCaseSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [decisionFilter, setDecisionFilter] = useState('');
  const [reviewFilter, setReviewFilter] = useState('');
  const [riskFilter, setRiskFilter] = useState('');
  const [sortBy, setSortBy] = useState('priority');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [search, setSearch] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newPriority, setNewPriority] = useState('HIGH');
  const [newComplaintRef, setNewComplaintRef] = useState('');
  const [newLoss, setNewLoss] = useState('');
  const [newOriginTxn, setNewOriginTxn] = useState('');
  const [newAccount, setNewAccount] = useState('');
  const [creating, setCreating] = useState(false);

  const handleCreateCase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const res = await apiClient.createManualCase({
        title: newTitle.trim(),
        priority: newPriority,
        complaint_ref: newComplaintRef.trim() || undefined,
        reported_loss_amount: newLoss.trim() || undefined,
        origin_txn_id: newOriginTxn.trim() || undefined,
        subject_account_id: newAccount.trim() || undefined,
      });
      setShowCreate(false);
      setNewTitle('');
      setNewComplaintRef('');
      setNewLoss('');
      setNewOriginTxn('');
      setNewAccount('');
      navigate(`/investigations/${res.case_id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setCases(await apiClient.getInvestigations({ limit: 200 }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const q = search.trim().toLowerCase();
  const shown = cases
    .filter((c) => !decisionFilter || c.filing_decision === decisionFilter)
    .filter((c) => !reviewFilter || (reviewFilter === 'todo' ? !c.analyst_review : !!c.analyst_review))
    .filter((c) => !riskFilter || c.final_risk_band === riskFilter)
    .filter((c) => !fromDate || c.created_at.slice(0, 10) >= fromDate)
    .filter((c) => !toDate || c.created_at.slice(0, 10) <= toDate)
    .filter(
      (c) =>
        !q ||
        [c.subject_name, c.case_id, c.alert_id, c.headline].some((v) =>
          (v || '').toLowerCase().includes(q),
        ),
    )
    .sort((a, b) => sortBy === 'oldest' ? a.created_at.localeCompare(b.created_at) : sortBy === 'risk' ? b.final_risk_score - a.final_risk_score : sortBy === 'newest' ? b.created_at.localeCompare(a.created_at) : byReviewOrder(a, b));

  const todo = cases.filter((c) => !c.analyst_review).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b-2 border-dashed border-black">
        <div>
          <span className="inline-block font-mono text-[10px] font-bold uppercase tracking-widest px-3 py-0.5 rounded-full border-2 border-black bg-white mb-1.5">
            SUSHEVA BANK · REVIEW INBOX
          </span>
          <h1 className="font-display text-2xl font-bold uppercase tracking-tight">Cases</h1>
          <p className="font-mono text-xs mt-1">
            {todo} AWAITING REVIEW · SORTED TIER 1 → CLOSURE MEMO
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowCreate((prev) => !prev)}
            className="px-4 py-2 bg-white text-black font-mono text-xs font-bold uppercase brutal-btn hover:bg-black hover:text-white inline-flex items-center gap-1.5"
          >
            <Plus className="h-3.5 w-3.5" />
            {showCreate ? 'Close' : 'New Case'}
          </button>
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="px-4 py-2 bg-white text-black font-mono text-xs font-bold uppercase brutal-btn hover:bg-black hover:text-white inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          {todo > 0 && (
            <button
              type="button"
              onClick={() => {
                const first = [...cases].sort(byReviewOrder)[0];
                if (first) navigate(`/investigations/${first.case_id}`);
              }}
              className="px-5 py-2 bg-black text-white font-mono text-xs font-bold uppercase brutal-btn hover:bg-white hover:text-black inline-flex items-center gap-1.5"
            >
              <span>Start reviewing ({todo})</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="px-5 py-3 rounded-full border-2 border-black bg-black text-white font-mono text-xs flex items-center justify-between gap-3">
          <span>[ERROR] Could not load cases: {error}</span>
          <button
            type="button"
            onClick={load}
            className="px-3.5 py-1 rounded-full border border-white bg-white text-black font-bold uppercase"
          >
            Retry
          </button>
        </div>
      )}

      {showCreate && (
        <form onSubmit={handleCreateCase} className="brutal-card p-5 space-y-3">
          <h2 className="font-display text-sm font-bold uppercase border-b-2 border-dashed border-black pb-2">
            Open New Manual / Complaint Investigation Case
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Case title (e.g. NCRP UPI Mule Fraud) *"
              className="px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs"
              required
            />
            <select
              value={newPriority}
              onChange={(e) => setNewPriority(e.target.value)}
              className="px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs font-bold uppercase"
            >
              <option value="CRITICAL">CRITICAL PRIORITY</option>
              <option value="HIGH">HIGH PRIORITY</option>
              <option value="MEDIUM">MEDIUM PRIORITY</option>
              <option value="LOW">LOW PRIORITY</option>
            </select>
            <input
              type="text"
              value={newComplaintRef}
              onChange={(e) => setNewComplaintRef(e.target.value)}
              placeholder="Complaint / NCRP Ref"
              className="px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs"
            />
            <input
              type="text"
              value={newLoss}
              onChange={(e) => setNewLoss(e.target.value)}
              placeholder="Reported Loss ₹ (e.g. 150000.00)"
              className="px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs"
            />
            <input
              type="text"
              value={newOriginTxn}
              onChange={(e) => setNewOriginTxn(e.target.value)}
              placeholder="Origin Txn ID (optional)"
              className="px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs"
            />
            <input
              type="text"
              value={newAccount}
              onChange={(e) => setNewAccount(e.target.value)}
              placeholder="Subject Account ID (optional)"
              className="px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs"
            />
          </div>
          <button
            type="submit"
            disabled={creating || !newTitle.trim()}
            className="px-5 py-2 bg-black text-white font-mono text-xs font-bold uppercase brutal-btn hover:bg-white hover:text-black disabled:opacity-40"
          >
            {creating ? 'Creating…' : 'Create Case'}
          </button>
        </form>
      )}

      {/* Pill Filter Toolbar */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="flex-1 min-w-[220px] relative">
          <Search className="h-4 w-4 text-black absolute left-4 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Filter by customer, case ID, alert ID, or finding…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 rounded-full bg-white border-2 border-black font-mono text-xs text-black focus:outline-none focus:shadow-brutal-sm"
          />
        </div>
        <select
          aria-label="Filter by recommendation"
          value={decisionFilter}
          onChange={(e) => setDecisionFilter(e.target.value)}
          className="px-4 py-2.5 rounded-full bg-white border-2 border-black font-mono text-xs font-bold uppercase text-black focus:outline-none focus:shadow-brutal-sm"
        >
          <option value="">All recommendations</option>
          <option value="FILE_STR">File STR</option>
          <option value="NO_FILE">Do not file (memo)</option>
        </select>
        <select aria-label="Filter by risk band" value={riskFilter} onChange={(e) => setRiskFilter(e.target.value)} className="px-4 py-2.5 rounded-full bg-white border-2 border-black font-mono text-xs font-bold uppercase">
          <option value="">All risk bands</option><option value="CRITICAL">Critical</option><option value="HIGH">High</option><option value="MEDIUM">Medium</option><option value="LOW">Low</option>
        </select>
        <select aria-label="Sort cases" value={sortBy} onChange={(e) => setSortBy(e.target.value)} className="px-4 py-2.5 rounded-full bg-white border-2 border-black font-mono text-xs font-bold uppercase">
          <option value="priority">Review priority</option><option value="risk">Highest risk</option><option value="newest">Newest</option><option value="oldest">Oldest</option>
        </select>
        <label className="flex items-center gap-2 rounded-full border-2 border-black px-3 py-2 font-mono text-[10px] uppercase">From<input aria-label="Cases from date" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="bg-transparent text-xs"/></label>
        <label className="flex items-center gap-2 rounded-full border-2 border-black px-3 py-2 font-mono text-[10px] uppercase">To<input aria-label="Cases to date" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="bg-transparent text-xs"/></label>
        <select
          aria-label="Filter by review status"
          value={reviewFilter}
          onChange={(e) => setReviewFilter(e.target.value)}
          className="px-4 py-2.5 rounded-full bg-white border-2 border-black font-mono text-xs font-bold uppercase text-black focus:outline-none focus:shadow-brutal-sm"
        >
          <option value="">All review states</option>
          <option value="todo">Needs review</option>
          <option value="done">Reviewed</option>
        </select>
      </div>

      {/* Cases List */}
      <div className="brutal-card overflow-hidden">
        {loading ? (
          <div className="p-10 text-center font-mono text-xs">LOADING CASES…</div>
        ) : shown.length === 0 ? (
          <div className="p-10 text-center font-mono text-xs space-y-3">
            <p>
              {cases.length === 0
                ? 'NO INVESTIGATED CASES YET. START ONE FROM ALERTS.'
                : 'NO CASES MATCH THE ACTIVE FILTERS.'}
            </p>
            {cases.length === 0 && (
              <button
                type="button"
                onClick={() => navigate('/alerts')}
                className="px-5 py-2 bg-black text-white font-mono text-xs font-bold uppercase brutal-btn hover:bg-white hover:text-black"
              >
                Go to Alerts
              </button>
            )}
          </div>
        ) : (
          <ul className="divide-y-2 divide-black">
            {shown.map((c) => {
              const blocked = c.report_status === 'BLOCKED_UNVERIFIED_CLAIMS';
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => navigate(`/investigations/${c.case_id}`)}
                    className="w-full text-left px-6 py-4 bg-white hover:bg-black hover:text-white transition-colors flex items-center gap-4"
                  >
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-sm font-bold">{c.subject_name || c.alert_id}</span>
                        <span className="font-mono text-[11px] opacity-80">{c.case_id}</span>
                        <FilingBadge decision={c.filing_decision} tier={c.filing_tier} />
                        <span className="font-mono text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full border border-current">{c.final_risk_band} · {Math.round(c.final_risk_score)}</span>
                        {c.analyst_review ? (
                          <span className="font-mono text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full border border-current">
                            {REVIEW_LABEL[c.analyst_review] ?? c.analyst_review}
                          </span>
                        ) : (
                          <span className="font-mono text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full border border-dashed border-current">
                            NEEDS REVIEW
                          </span>
                        )}
                      </div>
                      <p className="text-xs truncate opacity-90">
                        {c.headline || 'No summary headline recorded.'}
                      </p>
                    </div>

                    <div className="hidden sm:flex flex-col items-end gap-1 font-mono text-[11px] shrink-0">
                      <span className="font-bold uppercase">
                        {blocked ? '[!] UNVERIFIED CLAIMS' : '[✓] FACTS VERIFIED'}
                      </span>
                      <span className="tabular-nums opacity-80">{formatDateTime(c.created_at)}</span>
                    </div>
                    <span className="h-8 w-8 rounded-full border-2 border-current flex items-center justify-center shrink-0">
                      <ChevronRight className="h-4 w-4" />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
};
