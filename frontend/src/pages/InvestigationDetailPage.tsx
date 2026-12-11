import React, { useCallback, useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Check, ChevronRight } from 'lucide-react';
import { apiClient, isOffline, subscribeOffline } from '../api/client';
import { getAnalystAuditId } from '../auth/demoAuth';
import { InvestigationCaseDetail } from '../types';
import { RiskBadge } from '../components/RiskBadge';
import { DecisionBadge } from '../components/DecisionBadge';
import { AgentTrailCard } from '../components/AgentTrailCard';
import { NetworkGraphView } from '../components/NetworkGraphView';
import { SarReportViewer } from '../components/SarReportViewer';
import { FeedbackModal } from '../components/FeedbackModal';
import { CaseSummary } from '../components/CaseSummary';
import { CaseCollaborationPanel } from '../components/CaseCollaborationPanel';
import { FilingBadge } from '../components/FilingBadge';
import { alertTypeLabel, REVIEW_LABEL, byReviewOrder, formatDateTime } from '../labels';

const formatKey = (k: string) => k.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

const formatValue = (v: unknown): string => {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'YES' : 'NO';
  if (typeof v === 'number') return Number.isInteger(v) ? v.toLocaleString('en-IN') : v.toFixed(2);
  if (Array.isArray(v)) {
    if (v.length === 0) return 'None';
    if (v.every((x) => typeof x !== 'object')) return v.join(', ');
    return `${v.length} item(s)`;
  }
  if (typeof v === 'object') return `${Object.keys(v as Record<string, unknown>).length} fields`;
  return String(v);
};

const StructuredEvidencePanel: React.FC<{ title: string; subtitle: string; data: Record<string, any> }> = ({
  title,
  subtitle,
  data,
}) => {
  const entries = Object.entries(data || {}).filter(
    ([, v]) => typeof v !== 'object' || v === null || Array.isArray(v),
  );
  const hasData = Object.keys(data || {}).length > 0;

  return (
    <div className="brutal-card overflow-hidden">
      <div className="px-5 py-3.5 border-b-2 border-black bg-black text-white">
        <h4 className="font-mono text-xs font-bold uppercase tracking-wider">{title}</h4>
        <p className="font-mono text-[11px] mt-0.5 opacity-85">{subtitle}</p>
      </div>
      {!hasData ? (
        <div className="p-5 font-mono text-xs">No findings recorded for this agent.</div>
      ) : (
        <div className="p-5 space-y-3">
          {entries.length > 0 && (
            <dl className="divide-y border-t border-b border-black divide-black text-xs">
              {entries.map(([k, v]) => (
                <div key={k} className="py-2 flex items-baseline justify-between gap-4">
                  <dt className="font-mono uppercase text-[11px]">{formatKey(k)}</dt>
                  <dd className="font-mono font-bold text-right break-words max-w-[60%]">{formatValue(v)}</dd>
                </div>
              ))}
            </dl>
          )}
          <details className="text-xs font-mono">
            <summary className="cursor-pointer font-bold uppercase select-none underline">
              Raw JSON payload
            </summary>
            <pre className="mt-2 p-4 bg-white border-2 border-black rounded-2xl font-mono text-[11px] overflow-x-auto leading-relaxed">
              {JSON.stringify(data, null, 2)}
            </pre>
          </details>
        </div>
      )}
    </div>
  );
};

export const InvestigationDetailPage: React.FC = () => {
  const { caseId } = useParams<{ caseId: string }>();
  const navigate = useNavigate();
  const [caseData, setCaseData] = useState<InvestigationCaseDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [offline, setOffline] = useState(isOffline());
  const [view, setView] = useState<'summary' | 'report' | 'workspace' | 'details'>('summary');
  const [activeTab, setActiveTab] = useState<'trail' | 'subagents' | 'hypotheses' | 'audit' | 'score'>('trail');
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [approving, setApproving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [chain, setChain] = useState<{ valid: boolean; entries: number; reason?: string } | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [waitingCount, setWaitingCount] = useState<number | null>(null);

  useEffect(() => subscribeOffline(setOffline), []);

  const fetchDetail = useCallback(async () => {
    if (!caseId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const data = await apiClient.getInvestigationDetail(caseId);
      setCaseData(data);
    } catch (err) {
      setCaseData(null);
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [caseId]);

  const goNext = useCallback(async () => {
    try {
      const all = await apiClient.getInvestigations({ limit: 200 });
      const queue = all.filter((c) => c.case_id !== caseId && !c.analyst_review).sort(byReviewOrder);
      if (queue.length) {
        navigate(`/investigations/${queue[0].case_id}`);
      } else {
        navigate('/investigations');
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    }
  }, [caseId, navigate]);

  useEffect(() => {
    setSavedMsg(null);
    setActionError(null);
    setView('summary');
    fetchDetail();
    apiClient
      .getInvestigations({ limit: 200 })
      .then((all) => setWaitingCount(all.filter((c) => !c.analyst_review && c.case_id !== caseId).length))
      .catch(() => setWaitingCount(null));
  }, [caseId, fetchDetail]);

  useEffect(() => {
    if (view !== 'details' || activeTab !== 'audit' || !caseId) return;
    setChain(null);
    apiClient
      .verifyAuditChain(caseId)
      .then(setChain)
      .catch((err) =>
        setChain({ valid: false, entries: 0, reason: err instanceof Error ? err.message : String(err) }),
      );
  }, [view, activeTab, caseId, caseData]);

  const report = caseData?.sar_narrative_json || {};
  const blocked = report.verification?.approval_status === 'BLOCKED_UNVERIFIED_CLAIMS';

  const approve = useCallback(async () => {
    if (!caseId || offline) return;
    setApproving(true);
    setActionError(null);
    try {
      await apiClient.submitFeedback(caseId, {
        feedback_type: 'AGREE',
        notes: 'Approved the recommendation.',
        investigator_id: getAnalystAuditId(),
      });
      setSavedMsg('Approved and appended to the audit chain.');
      await fetchDetail();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setApproving(false);
    }
  }, [caseId, offline, fetchDetail]);

  // Keyboard shortcuts: A = approve, D = disagree, N = next case.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (!caseData || feedbackOpen || e.ctrlKey || e.metaKey || e.altKey) return;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) {
        return;
      }
      const k = e.key.toLowerCase();
      if (k === 'a' && !approving && !offline && !blocked) {
        e.preventDefault();
        approve();
      } else if (k === 'd' && !offline) {
        e.preventDefault();
        setFeedbackOpen(true);
      } else if (k === 'n') {
        e.preventDefault();
        goNext();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [caseData, feedbackOpen, approving, offline, blocked, approve, goNext]);

  if (loading) {
    return <div className="p-12 text-center font-mono text-xs">LOADING CASE…</div>;
  }

  if (loadError || !caseData) {
    return (
      <div className="p-8 brutal-card text-center space-y-4 max-w-lg mx-auto mt-6">
        <p className="font-display text-base font-bold uppercase">Could not load case {caseId}</p>
        {loadError && <p className="font-mono text-xs">{loadError}</p>}
        <div className="flex items-center justify-center gap-2.5 pt-2">
          <button
            type="button"
            onClick={fetchDetail}
            className="px-4 py-2 bg-white text-black font-mono text-xs font-bold uppercase brutal-btn hover:bg-black hover:text-white"
          >
            Retry
          </button>
          <button
            type="button"
            onClick={() => navigate('/investigations')}
            className="px-4 py-2 bg-black text-white font-mono text-xs font-bold uppercase brutal-btn hover:bg-white hover:text-black"
          >
            Back to cases
          </button>
        </div>
      </div>
    );
  }

  const subagents = caseData.subagent_evidence_json || {};
  const graphData = subagents.graph_data || subagents.graph_evidence || subagents.graph || {};
  const behaviorData = subagents.behavior_data || subagents.behavior_evidence || subagents.behavior || {};
  const documentData = subagents.document_data || subagents.document_evidence || subagents.documents || {};
  const intelligenceData =
    subagents.intelligence_data || subagents.intelligence_evidence || subagents.intelligence || {};
  const reasoning = caseData.reasoning_json || {};
  const latestReview = [...(caseData.feedback || [])].sort((a, b) => b.id - a.id)[0];

  return (
    <div className="space-y-5">
      {/* Back pill */}
      <button
        type="button"
        onClick={() => navigate('/investigations')}
        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border-2 border-black bg-white hover:bg-black hover:text-white font-mono text-xs font-bold uppercase transition-colors"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        <span>Back to cases</span>
      </button>

      {/* Case Header & Actions */}
      <div className="p-6 brutal-card flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
        <div className="space-y-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-xl font-bold uppercase tracking-tight">
              {report.subject_name || 'Unknown customer'}
            </h1>
            <FilingBadge decision={report.filing_decision?.decision} tier={report.filing_decision?.tier} />
          </div>
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
            <span className="px-3 py-0.5 rounded-full border-2 border-black font-bold uppercase">
              {alertTypeLabel(report.alert_type)}
            </span>
            {(report.subject_accounts || []).map((a: string) => (
              <span key={a} className="font-bold px-2.5 py-0.5 rounded-full border border-black">
                {a}
              </span>
            ))}
          </div>
          <p className="text-[11px] font-mono">
            {caseData.case_id} · ALERT {caseData.alert_id} · {formatDateTime(caseData.created_at)}
          </p>
          {latestReview && (
            <p className="font-mono text-xs pt-2 border-t border-dashed border-black">
              LAST REVIEW: <strong>{REVIEW_LABEL[latestReview.feedback_type] ?? latestReview.feedback_type}</strong>{' '}
              BY <strong>{latestReview.investigator_id}</strong>
              {latestReview.notes ? ` — “${latestReview.notes}”` : ''}
            </p>
          )}
        </div>

        <div className="flex flex-col items-stretch lg:items-end gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={approve}
              disabled={approving || offline || blocked}
              title={
                offline
                  ? 'Unavailable in offline snapshot mode'
                  : blocked
                    ? 'Approval blocked until unverified claims are fixed'
                    : 'Approve recommendation (shortcut: A)'
              }
              className="px-4 py-2 bg-black text-white font-mono text-xs font-bold uppercase brutal-btn hover:bg-white hover:text-black disabled:opacity-40 inline-flex items-center gap-1.5"
            >
              <Check className="h-3.5 w-3.5" />
              <span>{approving ? 'Saving…' : 'Approve'}</span>
              <kbd className="ml-1 text-[10px] px-1.5 py-0.5 rounded-full border border-current">A</kbd>
            </button>
            <button
              type="button"
              onClick={() => setFeedbackOpen(true)}
              disabled={offline}
              title={offline ? 'Unavailable in offline snapshot mode' : 'Record disagreement (shortcut: D)'}
              className="px-4 py-2 bg-white text-black font-mono text-xs font-bold uppercase brutal-btn hover:bg-black hover:text-white disabled:opacity-40 inline-flex items-center gap-1.5"
            >
              <span>Disagree…</span>
              <kbd className="text-[10px] px-1.5 py-0.5 rounded-full border border-current">D</kbd>
            </button>
            <button
              type="button"
              onClick={goNext}
              className="px-4 py-2 bg-white text-black font-mono text-xs font-bold uppercase brutal-btn hover:bg-black hover:text-white inline-flex items-center gap-1.5"
              title="Open the next case awaiting review (shortcut: N)"
            >
              <span>Next</span>
              <ChevronRight className="h-3.5 w-3.5" />
              <kbd className="text-[10px] px-1.5 py-0.5 rounded-full border border-current">N</kbd>
            </button>
          </div>

          {savedMsg && (
            <p className="font-mono text-xs font-bold bg-black text-white px-3.5 py-1 rounded-full">
              [✓] {savedMsg} Press N for next.
            </p>
          )}
          {waitingCount !== null && (
            <p className="text-[11px] font-mono tabular-nums uppercase">
              {waitingCount} OTHER CASE{waitingCount === 1 ? '' : 'S'} AWAITING REVIEW
            </p>
          )}
          {actionError && (
            <p className="font-mono text-xs bg-black text-white px-3.5 py-1.5 rounded-2xl max-w-sm lg:text-right">
              [NOT SAVED] {actionError}
            </p>
          )}
        </div>
      </div>

      {/* Primary Pill Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b-2 border-dashed border-black pb-3.5" role="tablist">
        {(
          [
            ['summary', 'Summary'],
            ['report', 'STR / Memo draft'],
            ['workspace', 'Tasks & notes'],
            ['details', 'Technical & audit details'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={view === key}
            onClick={() => setView(key)}
            className={`px-5 py-2 rounded-full border-2 border-black font-mono text-xs font-bold uppercase transition-colors ${
              view === key
                ? 'bg-black text-white shadow-brutal-sm'
                : 'bg-white text-black hover:bg-black hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {view === 'summary' && <CaseSummary caseData={caseData} />}

      {view === 'workspace' && <CaseCollaborationPanel caseId={caseData.case_id} />}

      {view === 'report' && (
        <SarReportViewer
          reportText={caseData.sar_report_text}
          sarJson={caseData.sar_narrative_json}
          caseId={caseData.case_id}
        />
      )}

      {view === 'details' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ['trail', `Agent steps (${caseData.agent_trail_json?.length || 0})`],
                ['subagents', 'Evidence collected'],
                ['hypotheses', `Hypotheses (${caseData.hypotheses?.length || 0})`],
                ['score', 'Risk score'],
                ['audit', `Audit chain (${caseData.audit_logs?.length || 0})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={`px-4 py-1.5 rounded-full border-2 border-black font-mono text-[11px] font-bold uppercase transition-colors ${
                  activeTab === key ? 'bg-black text-white' : 'bg-white text-black hover:bg-black hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {activeTab === 'trail' && (
            <div className="brutal-card overflow-hidden">
              <div className="px-5 py-3.5 border-b-2 border-black bg-black text-white flex items-center justify-between">
                <h3 className="font-mono text-xs font-bold uppercase tracking-wider">
                  Execution trace ({caseData.planner_mode} planner)
                </h3>
                <span className="font-mono text-[11px]">SELECT A STEP TO INSPECT PAYLOAD</span>
              </div>
              <div>
                {caseData.agent_trail_json?.length ? (
                  caseData.agent_trail_json.map((step, idx) => (
                    <AgentTrailCard key={idx} step={step} stepIndex={idx} />
                  ))
                ) : (
                  <div className="p-6 text-center font-mono text-xs">No execution steps recorded.</div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'subagents' && (
            <div className="space-y-5">
              <div className="p-6 brutal-card space-y-3">
                <div className="border-b-2 border-dashed border-black pb-2">
                  <h3 className="font-mono text-xs font-bold uppercase tracking-wider">
                    Graph relationship analysis (2-hop)
                  </h3>
                  <p className="font-mono text-[11px]">Directed NetworkX subgraph around the subject account</p>
                </div>
                <NetworkGraphView graphData={graphData} />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <StructuredEvidencePanel
                  title="Behavior baseline"
                  subtitle="Comparison against the account's own 45-day history"
                  data={behaviorData}
                />
                <StructuredEvidencePanel
                  title="KYC & document review"
                  subtitle="Occupation and account profile extraction from KYC notes"
                  data={documentData}
                />
              </div>

              <StructuredEvidencePanel
                title="Watchlist screening (mocked)"
                subtitle="Simulated PEP and sanctions checks — no live external watchlist feed"
                data={intelligenceData}
              />
            </div>
          )}

          {activeTab === 'hypotheses' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {caseData.hypotheses?.map((h) => (
                  <div key={h.id} className="p-5 brutal-card space-y-2.5">
                    <div className="flex items-center justify-between gap-2 border-b-2 border-dashed border-black pb-2">
                      <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded-full border border-black">
                        {h.hypothesis_id}
                      </span>
                      <span
                        className={`px-3 py-0.5 rounded-full font-mono text-[11px] font-bold uppercase border-2 border-black ${
                          h.status === 'SUPPORTED' ? 'bg-black text-white' : 'bg-white text-black'
                        }`}
                      >
                        {h.status} · {(h.probability * 100).toFixed(0)}%
                      </span>
                    </div>
                    <h4 className="font-display text-sm font-bold">{h.title}</h4>
                    <p className="text-xs leading-relaxed">{h.description}</p>
                    {h.corroborating_evidence && h.corroborating_evidence.length > 0 && (
                      <div className="pt-2 border-t border-dashed border-black">
                        <div className="font-mono text-[10px] font-bold uppercase mb-1">Corroborating</div>
                        <ul className="list-disc pl-4 space-y-0.5 text-xs">
                          {h.corroborating_evidence.map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {h.contradicting_evidence && h.contradicting_evidence.length > 0 && (
                      <div className="pt-2 border-t border-dashed border-black">
                        <div className="font-mono text-[10px] font-bold uppercase mb-1">Contradicting</div>
                        <ul className="list-disc pl-4 space-y-0.5 text-xs">
                          {h.contradicting_evidence.map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="p-5 brutal-card space-y-2">
                <h4 className="font-mono text-xs font-bold uppercase tracking-wider border-b-2 border-dashed border-black pb-1.5">
                  Preliminary synthesis
                </h4>
                <p className="text-xs leading-relaxed">
                  {reasoning.synthesis_summary ||
                    reasoning.synthesis ||
                    'No preliminary synthesis was recorded for this case.'}
                </p>
              </div>
            </div>
          )}

          {activeTab === 'score' && (
            <div className="p-6 brutal-card space-y-4">
              <div className="flex flex-wrap items-center gap-8">
                <div>
                  <span className="font-mono text-[10px] font-bold uppercase tracking-wider block mb-1.5">
                    Weighted risk score
                  </span>
                  <RiskBadge band={caseData.final_risk_band} score={caseData.final_risk_score} size="lg" />
                </div>
                <div>
                  <span className="font-mono text-[10px] font-bold uppercase tracking-wider block mb-1.5">
                    Score-band policy
                  </span>
                  {['ALLOW', 'REVIEW', 'BLOCK'].includes(caseData.final_decision) ? (
                    <DecisionBadge decision={caseData.final_decision} size="lg" />
                  ) : (
                    <span className="font-mono text-xs font-bold uppercase px-3.5 py-1 rounded-full border-2 border-black bg-black text-white">
                      ANALYST OVERRIDE: {caseData.final_decision}
                    </span>
                  )}
                </div>
              </div>
              <p className="text-xs">
                The weighted score is used only to assign urgency tiering. The filing decision itself is made
                deterministically from corroborated ledger evidence.
              </p>
              {caseData.decision_rationale && (
                <p className="p-4 bg-white border-2 border-dashed border-black rounded-2xl text-xs font-mono">
                  {caseData.decision_rationale}
                </p>
              )}
            </div>
          )}

          {activeTab === 'audit' && (
            <div className="brutal-card overflow-hidden">
              <div className="px-5 py-3.5 border-b-2 border-black bg-black text-white flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-mono text-xs font-bold uppercase tracking-wider">
                  SHA-256 hash-chained audit trail
                </h4>
                <span
                  className={`text-xs font-mono font-bold px-3 py-0.5 rounded-full border ${
                    !chain
                      ? 'border-white'
                      : chain.valid
                        ? 'bg-white text-black border-white'
                        : 'bg-black text-white border-white underline'
                  }`}
                  title={chain?.reason ?? 'Each entry hashes the previous entry hash.'}
                >
                  {!chain
                    ? 'VERIFYING CHAIN…'
                    : chain.valid
                      ? `[✓] VERIFIED · ${chain.entries} ENTRIES INTACT`
                      : `[!] CHAIN BROKEN — ${chain.reason}`}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b-2 border-black font-mono text-[11px] uppercase">
                      <th className="py-3 px-4 font-bold">Actor</th>
                      <th className="py-3 px-4 font-bold">Action</th>
                      <th className="py-3 px-4 font-bold">Summary</th>
                      <th className="py-3 px-4 font-bold text-right">Duration</th>
                      <th className="py-3 px-4 font-bold">SHA-256</th>
                      <th className="py-3 px-4 font-bold text-right">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black">
                    {caseData.audit_logs?.map((log) => (
                      <tr key={log.id} className="hover:bg-black hover:text-white transition-colors">
                        <td className="py-3 px-4 font-bold whitespace-nowrap">{log.actor}</td>
                        <td className="py-3 px-4 font-mono text-[11px] whitespace-nowrap">{log.action_type}</td>
                        <td className="py-3 px-4 max-w-xs truncate" title={log.description}>
                          {log.description}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-right whitespace-nowrap">
                          {log.execution_time_ms.toFixed(1)} ms
                        </td>
                        <td
                          className="py-3 px-4 font-mono text-[11px] max-w-[130px] truncate"
                          title={log.verification_hash}
                        >
                          {log.verification_hash}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-[11px] text-right whitespace-nowrap">
                          {formatDateTime(log.timestamp)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      <FeedbackModal
        caseId={caseData.case_id}
        filingDecision={report.filing_decision?.decision}
        isOpen={feedbackOpen}
        onClose={() => setFeedbackOpen(false)}
        onSubmitted={() => {
          setSavedMsg('Decision recorded in the audit chain.');
          fetchDetail();
        }}
      />
    </div>
  );
};
