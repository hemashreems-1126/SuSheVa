import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Download, FileText, Link2, ShieldCheck, ShieldX, Upload, UserRound } from 'lucide-react';
import { apiClient } from '../../api/client';
import { InvestigationCaseDetail } from '../../types';
import { SarReportViewer } from '../SarReportViewer';
import { Empty, RecommendationChip, SectionTitle, SourceTag } from '../ui';

/* ------------------------------------------------------------------ Linked cases */
export const LinkedCasesTab: React.FC<{ caseId: string }> = ({ caseId }) => {
  const [res, setRes] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { setRes(null); apiClient.getLinkedCases(caseId).then(setRes).catch((e) => setErr(e.message)); }, [caseId]);
  if (err) return <Empty title="Linked cases couldn't be loaded">{err}</Empty>;
  if (!res) return <div className="skeleton h-40" />;
  if (res.linked_cases.length === 0) return <Empty title="No linked cases">None of the {res.accounts_in_case} accounts in this case appear in another investigation.</Empty>;
  return (
    <div className="card overflow-hidden">
      <div className="border-b border-line px-5 py-3 text-sm text-slate-600">
        {res.linked_cases.length} other case(s) share accounts with this one. Cases whose money network includes this subject come first.
        {res.restricted_cases_excluded > 0 && ` ${res.restricted_cases_excluded} case(s) outside your access were left out.`}
      </div>
      <ul className="divide-y divide-line">
        {res.linked_cases.map((l: any) => (
          <li key={l.case_id}>
            <Link to={`/cases/${l.case_id}`} className="flex flex-col gap-2 px-5 py-3.5 hover:bg-slate-50 md:flex-row md:items-center">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{l.subject_name || l.case_id} <span className="text-xs font-normal text-slate-400">{l.case_id}</span></p>
                <p className="truncate text-sm text-slate-600">{l.headline}</p>
                <p className="mt-1 flex flex-wrap items-center gap-1 text-xs text-slate-500"><Link2 className="h-3.5 w-3.5" aria-hidden />Shared: <span className="font-mono">{l.shared_accounts.slice(0, 4).join(', ')}</span>{l.shared_accounts.length > 4 && <span>+{l.shared_accounts.length - 4} more</span>}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {l.shares_subject && <span className="chip-amber">Involves this subject</span>}
                <RecommendationChip decision={l.filing_decision} tier={l.filing_tier} />
                {l.reviewed && <span className="chip-slate">Reviewed</span>}
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
};

/* ------------------------------------------------------------------ Documents */
export const DocumentsTab: React.FC<{ caseId: string; subject?: string; readOnly: boolean }> = ({ caseId, subject, readOnly }) => {
  const [items, setItems] = useState<any[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const load = () => apiClient.listEvidence({ case_id: caseId }).then(setItems).catch((e) => { setErr(e.message); setItems([]); });
  useEffect(() => { setItems(null); load(); }, [caseId]);

  const upload = async (f?: File) => {
    if (!f) return;
    setBusy(true); setErr(null);
    try {
      await apiClient.uploadEvidence({ file: f, case_id: caseId, account_id: subject, description: 'Uploaded during case review' });
      await load();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); if (fileRef.current) fileRef.current.value = ''; }
  };

  return (
    <div className="space-y-4">
      <div className="card card-pad flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-semibold">Supporting documents</p>
          <p className="text-sm text-slate-600">Upload statements, invoices or GST certificates. The AI reads them and pulls out names, GSTIN, PAN, dates and amounts.</p>
        </div>
        <input ref={fileRef} type="file" className="hidden" accept=".pdf,.png,.jpg,.jpeg,.txt,.csv,.json,.md,.xlsx,.doc,.docx" onChange={(e) => upload(e.target.files?.[0])} />
        <button className="btn-primary" disabled={busy || readOnly} onClick={() => fileRef.current?.click()}>
          <Upload className="h-4 w-4" aria-hidden />{busy ? 'Uploading and reading…' : 'Upload document'}
        </button>
      </div>
      {err && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{err}</p>}
      {!items ? <div className="skeleton h-28" /> : items.length === 0 ? (
        <Empty title="No documents yet">Files you upload are stored with a SHA-256 fingerprint, so any later change is detectable.</Empty>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {items.map((d) => {
            const ex = d.ai_extraction;
            const f = ex?.fields || {};
            return (
              <li key={d.evidence_id} className="card card-pad">
                <div className="flex items-start gap-3">
                  <FileText className="mt-0.5 h-5 w-5 text-navy-700" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{d.filename}</p>
                    <p className="text-xs text-slate-500">{d.uploaded_by} · {d.created_at ? new Date(d.created_at).toLocaleString('en-IN') : ''}</p>
                    <p className="mt-1 truncate font-mono text-[11px] text-slate-400" title={d.sha256_hash}>SHA-256 {d.sha256_hash}</p>
                  </div>
                  <button className="btn-secondary !px-2.5" aria-label={`Download ${d.filename}`} onClick={() => apiClient.downloadEvidence(d.evidence_id, d.filename)}><Download className="h-4 w-4" /></button>
                </div>
                {ex && (
                  <div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <p className="eyebrow">What the AI read</p>
                      {ex.generated_by === 'pattern_match' ? <span className="chip-slate">Pattern match</span> : <SourceTag generatedBy={ex.generated_by} />}
                    </div>
                    {ex.characters_read === 0 ? <p className="text-xs text-slate-600">{ex.note || 'No text could be read from this file.'}</p> : (
                      <dl className="grid grid-cols-[auto,1fr] gap-x-3 gap-y-1 text-xs">
                        {[['Type', f.document_type], ['Name', f.business_or_person_name], ['GSTIN', f.gstin], ['PAN', f.pan],
                          ['Dates', (f.dates || []).join(', ')], ['Amounts', (f.amounts || []).map((a: string) => `₹${a}`).join(', ')], ['Summary', f.summary]]
                          .filter(([, v]) => v).map(([k, v]) => (<React.Fragment key={k as string}><dt className="text-slate-500">{k}</dt><dd className="break-words">{v}</dd></React.Fragment>))}
                      </dl>
                    )}
                    <p className="mt-2 text-[11px] text-amber-800">{ex.label}</p>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

/* ------------------------------------------------------------------ STR draft */
export const StrDraftTab: React.FC<{ data: InvestigationCaseDetail }> = ({ data }) => {
  const [busy, setBusy] = useState<string | null>(null);
  const nar = data.sar_narrative_json || {};
  const dl = async (fmt: 'pdf' | 'xlsx' | 'json') => {
    setBusy(fmt);
    try { await apiClient.downloadCaseReport(data.case_id, fmt); } finally { setBusy(null); }
  };
  return (
    <div className="space-y-4">
      <div className="card card-pad flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-semibold">{data.filing_decision === 'FILE_STR' ? 'Draft STR for FIU-IND' : 'Closure memo'}</p>
          <div className="mt-1 flex flex-wrap gap-2"><SourceTag generatedBy={nar.drafted_by?.startsWith('llm:') ? nar.drafted_by : 'fallback'} />
            {nar.claims_kept_verbatim > 0 && <span className="chip-slate">{nar.claims_kept_verbatim} sentence(s) kept word-for-word</span>}</div>
        </div>
        <div className="flex flex-wrap gap-2">
          {(['pdf', 'xlsx', 'json'] as const).map((f) => (
            <button key={f} className="btn-secondary" disabled={!!busy} onClick={() => dl(f)}><Download className="h-4 w-4" aria-hidden />{busy === f ? 'Preparing…' : f.toUpperCase()}</button>
          ))}
        </div>
      </div>
      <SarReportViewer reportText={data.sar_report_text} sarJson={nar} caseId={data.case_id} />
      <p className="text-xs text-slate-500">SentinelGraph prepares the report; filing on FIU-IND's FINnet portal is done by the Principal Officer.</p>
    </div>
  );
};

/* ------------------------------------------------------------------ Audit */
export const AuditTab: React.FC<{ data: InvestigationCaseDetail }> = ({ data }) => {
  const [chain, setChain] = useState<any>(null);
  const [share, setShare] = useState<any>(null);
  const logs = [...(data.audit_logs || [])];
  useEffect(() => {
    setChain(null);
    apiClient.verifyAuditChain(data.case_id).then(setChain).catch((e) => setChain({ valid: false, reason: e.message }));
    apiClient.getAiShare(data.case_id).then(setShare).catch(() => undefined);
  }, [data.case_id, data.audit_logs?.length]);
  const human = (a: string) => a.startsWith('ComplianceOfficer');

  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-3">
        <div className={`card card-pad md:col-span-2 ${chain?.valid ? 'border-emerald-200' : chain ? 'border-red-200' : ''}`}>
          <div className="flex items-center gap-3">
            {chain?.valid ? <ShieldCheck className="h-8 w-8 text-emerald-600" aria-hidden /> : <ShieldX className={`h-8 w-8 ${chain ? 'text-red-600' : 'text-slate-300'}`} aria-hidden />}
            <div>
              <p className="font-semibold">{!chain ? 'Verifying the chain…' : chain.valid ? 'Audit chain intact' : 'Audit chain problem'}</p>
              <p className="text-sm text-slate-600">{!chain ? '' : chain.valid ? `All ${chain.entries} entries re-hashed and linked correctly. Any edit, deletion or reordering would show here.` : chain.reason}</p>
            </div>
          </div>
        </div>
        <div className="card card-pad">
          <p className="eyebrow">Who did the work on this case</p>
          {share?.ai_pct != null ? (
            <>
              <p className="mt-1 text-2xl font-bold num">{share.ai_pct}% AI</p>
              <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-amber-400"><div className="bg-brand" style={{ width: `${share.ai_pct}%` }} /></div>
              <p className="mt-2 text-xs text-slate-500 num">{share.ai_steps} AI steps · {share.human_steps} human</p>
            </>
          ) : <div className="skeleton mt-2 h-10" />}
        </div>
      </div>
      <div className="card overflow-hidden">
        <ol className="divide-y divide-line">
          {logs.map((l: any, i: number) => (
            <li key={l.id ?? i} className="flex gap-3 px-5 py-3">
              <span className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full text-[11px] font-bold ${human(l.actor) ? 'bg-amber-100 text-amber-800' : l.actor.startsWith('LLM') ? 'bg-brand-50 text-brand-700' : 'bg-navy-50 text-navy-700'}`}>
                {human(l.actor) ? <UserRound className="h-3.5 w-3.5" aria-label="Human" /> : i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2"><p className="text-sm font-semibold">{l.actor}</p><span className="chip-slate">{l.action_type}</span></div>
                <p className="text-sm text-slate-600">{l.description}</p>
                <p className="mt-0.5 truncate font-mono text-[11px] text-slate-400" title={l.verification_hash}>
                  {l.timestamp ? new Date(l.timestamp).toLocaleString('en-IN') : ''} · hash {l.verification_hash?.slice(0, 16)}… ← prev {String(l.prev_hash || '').slice(0, 8)}…
                </p>
              </div>
            </li>
          ))}
        </ol>
      </div>
      <p className="flex items-center gap-1.5 text-xs text-slate-500"><CheckCircle2 className="h-3.5 w-3.5" aria-hidden />Each entry's hash includes the previous entry's hash, so the log can't be changed silently.</p>
    </div>
  );
};

export { SectionTitle };
