import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Check, ChevronRight, Lock, MessageSquareText, ThumbsDown } from 'lucide-react';
import { apiClient, isOffline, subscribeOffline } from '../api/client';
import { getAnalystAuditId, getDemoSession } from '../auth/demoAuth';
import { alertTypeLabel, REVIEW_LABEL } from '../labels';
import { AiBriefing, InvestigationCaseDetail } from '../types';
import { ConfidencePill, Empty, FileByChip, RecommendationChip, SkeletonRows } from '../components/ui';
import { AgentPipeline } from '../components/case/AgentPipeline';
import { SummaryTab } from '../components/case/SummaryTab';
import { MoneyTrailTab } from '../components/case/MoneyTrailTab';
import { AuditTab, DocumentsTab, LinkedCasesTab, StrDraftTab } from '../components/case/CaseTabs';
import { CopilotPanel } from '../components/case/CopilotPanel';
import { DisagreeModal } from '../components/case/DisagreeModal';

type Tab = 'summary' | 'money' | 'linked' | 'documents' | 'str' | 'audit';
const TABS: Array<[Tab, string]> = [
  ['summary', 'Summary'], ['money', 'Money trail'], ['linked', 'Linked cases'],
  ['documents', 'Documents'], ['str', 'STR draft'], ['audit', 'Audit'],
];

export const CaseWorkspacePage: React.FC = () => {
  const { caseId } = useParams<{ caseId: string }>();
  const navigate = useNavigate();
  const session = getDemoSession();
  const isPO = session?.role === 'Principal Officer';
  const isAuditor = session?.role === 'Compliance Auditor';
  const [data, setData] = useState<InvestigationCaseDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [briefing, setBriefing] = useState<AiBriefing | null>(null);
  const [briefingLoading, setBriefingLoading] = useState(false);
  const [tab, setTab] = useState<Tab>('summary');
  const [offline, setOffline] = useState(isOffline());
  const [copilot, setCopilot] = useState(false);
  const [disagree, setDisagree] = useState(false);
  const [approving, setApproving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => { const unsubscribe = subscribeOffline(setOffline); return () => { unsubscribe(); }; }, []);

  const load = useCallback(async () => {
    if (!caseId) return;
    try {
      const d = await apiClient.getInvestigationDetail(caseId);
      setData(d);
      setError(null);
      if (d.ai_briefing) setBriefing(d.ai_briefing);
      else {
        setBriefingLoading(true);
        apiClient.getCaseBriefing(caseId).then(setBriefing).catch(() => setBriefing(null)).finally(() => setBriefingLoading(false));
      }
    } catch (e: any) {
      setError(e.message);
    }
  }, [caseId]);

  useEffect(() => { setData(null); setBriefing(null); setTab('summary'); setMsg(null); load(); }, [load]);

  const goNext = useCallback(async () => {
    try {
      const q = await apiClient.getInvestigations({ review: 'pending', order: 'urgency', limit: 3 });
      const next = q.find((c) => c.case_id !== caseId);
      navigate(next ? `/cases/${next.case_id}` : '/cases');
    } catch { navigate('/cases'); }
  }, [caseId, navigate]);

  const nar = data?.sar_narrative_json || {};
  const blocked = nar.verification?.approval_status === 'BLOCKED_UNVERIFIED_CLAIMS';
  const reviewed = !!data?.analyst_review || (data?.feedback?.length ?? 0) > 0;
  const canAct = !!data && !offline && !reviewed && !isAuditor;

  const approve = useCallback(async () => {
    if (!caseId || !canAct || blocked) return;
    setApproving(true); setMsg(null);
    try {
      await apiClient.submitFeedback(caseId, {
        feedback_type: 'AGREE',
        notes: isPO ? 'Principal Officer approved the AI recommendation.' : 'Analyst approved the AI recommendation.',
        investigator_id: getAnalystAuditId(),
      });
      setMsg({ ok: true, text: 'Approved and added to the audit chain.' });
      await load();
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    } finally { setApproving(false); }
  }, [caseId, canAct, blocked, isPO, load]);

  // Keyboard shortcuts: A approve, D disagree, N next, C copilot.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (disagree || copilot || e.ctrlKey || e.metaKey || e.altKey) return;
      if (t && (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable)) return;
      const k = e.key.toLowerCase();
      if (k === 'a') approve();
      else if (k === 'd' && canAct) setDisagree(true);
      else if (k === 'n') goNext();
      else if (k === 'c') setCopilot(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [approve, canAct, disagree, copilot, goNext]);

  if (error) return <Empty title="This case couldn't be loaded" action={<Link to="/cases" className="btn-secondary">Back to cases</Link>}>{error}</Empty>;
  if (!data) return <SkeletonRows rows={5} />;

  const subject: string | undefined = nar.subject_accounts?.[0] || nar.subject_id;
  const lastReview = data.feedback?.[data.feedback.length - 1];

  return (
    <div className="space-y-6">
      <Link to="/cases" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-ink"><ArrowLeft className="h-4 w-4" aria-hidden />Cases</Link>

      <header className="card card-pad">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight">{data.subject_name || 'Unknown subject'}</h1>
              <RecommendationChip decision={data.filing_decision} tier={data.filing_tier} />
            </div>
            <p className="mt-1 text-sm text-slate-600">
              {alertTypeLabel(nar.alert_type)} · <span className="font-mono">{subject}</span> · {data.case_id} · investigated {data.completed_at ? new Date(data.completed_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : ''}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <ConfidencePill confidence={briefing?.confidence} />
              <FileByChip fileBy={data.file_by} reviewed={reviewed} />
              <span className="chip-slate">{data.planner_mode === 'adaptive' ? 'AI-planned investigation' : 'Standard checklist'}</span>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button className="btn-secondary" onClick={() => setCopilot(true)}><MessageSquareText className="h-4 w-4" aria-hidden />Ask copilot<kbd className="ml-1 rounded border border-line px-1 text-[10px] text-slate-500">C</kbd></button>
            {!reviewed && (
              <>
                <button className="btn-danger" disabled={!canAct} onClick={() => setDisagree(true)}><ThumbsDown className="h-4 w-4" aria-hidden />Disagree<kbd className="ml-1 rounded border border-red-200 px-1 text-[10px]">D</kbd></button>
                <button className="btn-primary" disabled={!canAct || blocked || approving} onClick={approve}>
                  {blocked ? <Lock className="h-4 w-4" aria-hidden /> : <Check className="h-4 w-4" aria-hidden />}
                  {approving ? 'Saving…' : isPO && data.filing_decision === 'FILE_STR' ? 'Approve & sign off' : 'Approve'}
                  <kbd className="ml-1 rounded border border-white/40 px-1 text-[10px]">A</kbd>
                </button>
              </>
            )}
            <button className="btn-secondary" onClick={goNext}>Next<ChevronRight className="h-4 w-4" aria-hidden /></button>
          </div>
        </div>

        {blocked && !reviewed && (
          <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">
            Approval is locked: {nar.verification?.unverified_claims} claim(s) in the report couldn't be proven from the ledger. You can still disagree.
          </p>
        )}
        {isAuditor && <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">You're signed in as an auditor, so this case is read-only.</p>}
        {reviewed && lastReview && (
          <p className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">
            {REVIEW_LABEL[lastReview.feedback_type] ?? lastReview.feedback_type} by {lastReview.investigator_id}
            {lastReview.notes ? `: "${lastReview.notes}"` : ''}
          </p>
        )}
        {msg && <p className={`mt-4 rounded-lg p-3 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-900' : 'bg-red-50 text-red-800'}`} role="status">{msg.text}</p>}
      </header>

      <AgentPipeline trail={data.agent_trail_json} />

      <div className="flex gap-1 overflow-x-auto rounded-xl bg-white p-1 ring-1 ring-line" role="tablist" aria-label="Case sections">
        {TABS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={`tab ${tab === k ? 'tab-active' : ''}`} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>

      <div role="tabpanel">
        {tab === 'summary' && <SummaryTab data={data} briefing={briefing} briefingLoading={briefingLoading} />}
        {tab === 'money' && <MoneyTrailTab data={data} subject={subject} />}
        {tab === 'linked' && <LinkedCasesTab caseId={data.case_id} />}
        {tab === 'documents' && <DocumentsTab caseId={data.case_id} subject={subject} readOnly={offline || isAuditor} />}
        {tab === 'str' && <StrDraftTab data={data} />}
        {tab === 'audit' && <AuditTab data={data} />}
      </div>

      <CopilotPanel caseId={data.case_id} open={copilot} onClose={() => setCopilot(false)} />
      <DisagreeModal caseId={data.case_id} filingDecision={data.filing_decision} open={disagree} onClose={() => setDisagree(false)}
        onDone={() => { setMsg({ ok: true, text: 'Disagreement recorded in the audit chain.' }); load(); }} />
    </div>
  );
};

export default CaseWorkspacePage;
