import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, HelpCircle, XCircle } from 'lucide-react';
import { AiBriefing, InvestigationCaseDetail } from '../../types';
import { ConfidencePill, SourceTag } from '../ui';

const RISK_PARTS: Array<[string, string]> = [
  ['raw_alert_score', 'Alert strength'],
  ['graph_risk_score', 'Money network'],
  ['behavior_risk_score', 'Behaviour vs baseline'],
  ['intel_risk_score', 'Screening'],
  ['doc_risk_score', 'KYC flags'],
];

const STRENGTH: Record<string, string> = { STRONG: 'chip-red', MODERATE: 'chip-amber', WEAK: 'chip-slate' };

export const SummaryTab: React.FC<{ data: InvestigationCaseDetail; briefing: AiBriefing | null; briefingLoading: boolean }> = ({ data, briefing, briefingLoading }) => {
  const nar = data.sar_narrative_json || {};
  const claims: any[] = nar.claims || [];
  const grounds: any[] = nar.grounds_of_suspicion || [];
  const verification = nar.verification || {};
  const riskStep: any = (data.agent_trail_json || []).find((s: any) => s.agent_name?.startsWith('RiskAssignmentAgent'));
  const breakdown = riskStep?.details?.feature_score_breakdown || {};
  const [open, setOpen] = useState<string | null>(null);
  const docStep: any = (data.agent_trail_json || []).find((s: any) => s.agent_name === 'DocumentAnalysisAgent');
  const kyc = docStep?.details?.profile_check as
    | { verdict: string; reasons: string[]; declared_source_of_funds: string; follow_up?: string[]; generated_by?: string }
    | undefined;
  const kycChip: Record<string, string> = { CONSISTENT: 'chip-green', INCONSISTENT: 'chip-red', UNCLEAR: 'chip-amber' };

  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <div className="space-y-6 lg:col-span-3">
        <section className="card card-pad" aria-labelledby="brief-h">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 id="brief-h" className="text-base font-semibold">AI briefing</h2>
            <div className="flex flex-wrap gap-2">
              <ConfidencePill confidence={briefing?.confidence} />
              <SourceTag generatedBy={briefing?.generated_by} />
            </div>
          </div>
          {briefingLoading && !briefing ? (
            <div className="space-y-2"><div className="skeleton h-4 w-full" /><div className="skeleton h-4 w-5/6" /><div className="skeleton h-4 w-2/3" /></div>
          ) : briefing ? (
            <div className="space-y-4 text-[15px] leading-relaxed">
              <div><p className="eyebrow mb-1">What happened</p><p>{briefing.what_happened}</p></div>
              <div><p className="eyebrow mb-1">Why it matters</p><p>{briefing.why_it_matters}</p></div>
              <div className="rounded-lg bg-navy-50 p-3"><p className="eyebrow mb-1 !text-navy-700">AI recommendation</p><p className="font-semibold text-navy-900">{briefing.recommendation}</p></div>
              {briefing.uncertainties?.length > 0 && (
                <div>
                  <p className="eyebrow mb-1">Worth double-checking</p>
                  <ul className="space-y-1.5">
                    {briefing.uncertainties.map((u) => (
                      <li key={u} className="flex gap-2 text-sm text-slate-700"><HelpCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden />{u}</li>
                    ))}
                  </ul>
                </div>
              )}
              <p className="text-xs text-slate-500">Written only from facts that passed the ledger check below.</p>
            </div>
          ) : <p className="text-sm text-slate-600">The briefing couldn't be loaded.</p>}
        </section>

        {kyc && (
          <section className="card card-pad" aria-labelledby="kyc-h">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 id="kyc-h" className="text-base font-semibold">KYC profile vs activity</h2>
              <div className="flex flex-wrap gap-2">
                <span className={kycChip[kyc.verdict] || 'chip-slate'}>{kyc.verdict.toLowerCase()}</span>
                <SourceTag generatedBy={kyc.generated_by} />
              </div>
            </div>
            <p className="text-sm"><span className="text-slate-500">Declared source of funds: </span>{kyc.declared_source_of_funds}</p>
            <ul className="mt-2 space-y-1 text-sm text-slate-700">{kyc.reasons.map((r) => <li key={r}>• {r}</li>)}</ul>
            {kyc.follow_up && kyc.follow_up.length > 0 && (
              <p className="mt-2 text-sm"><span className="text-slate-500">Documents to request: </span>{kyc.follow_up.join(', ')}</p>
            )}
            <p className="mt-2 text-xs text-slate-500">For the investigator's judgement only; it does not change the risk score or the filing decision.</p>
          </section>
        )}

        <section className="card card-pad" aria-labelledby="facts-h">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 id="facts-h" className="text-base font-semibold">Facts checked against the ledger</h2>
            <span className={verification.approval_status === 'BLOCKED_UNVERIFIED_CLAIMS' ? 'chip-red' : 'chip-green'}>
              {verification.verified_claims ?? 0}/{verification.total_claims ?? claims.length} verified
            </span>
          </div>
          <ul className="divide-y divide-line">
            {claims.map((c) => {
              const ok = c.status === 'VERIFIED';
              const isOpen = open === c.claim_id;
              return (
                <li key={c.claim_id} className="py-2.5">
                  <button className="flex w-full items-start gap-3 text-left" onClick={() => setOpen(isOpen ? null : c.claim_id)} aria-expanded={isOpen}>
                    {ok ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-label="Verified" />
                        : <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" aria-label="Not verified" />}
                    <span className="flex-1 text-sm">{c.text}</span>
                    <span className="chip-slate shrink-0">{(c.evidence_ids || []).length} records</span>
                    <ChevronDown className={`mt-0.5 h-4 w-4 shrink-0 text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} aria-hidden />
                  </button>
                  {isOpen && (
                    <div className="ml-8 mt-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
                      <p className="font-semibold">Records cited</p>
                      <p className="mt-1 break-words font-mono">{(c.evidence_ids || []).join(', ') || '—'}</p>
                      {c.recomputed && <p className="mt-2"><span className="font-semibold">Re-computed from the ledger:</span> {Object.entries(c.recomputed).map(([k, v]) => `${k.replace(/_/g, ' ')} = ${v}`).join(' · ')}</p>}
                      {!ok && c.verification_notes?.length > 0 && <p className="mt-2 text-red-700">{c.verification_notes.join(' ')}</p>}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      <div className="space-y-6 lg:col-span-2">
        <section className="card card-pad" aria-labelledby="flags-h">
          <h2 id="flags-h" className="mb-3 text-base font-semibold">{data.filing_decision === 'FILE_STR' ? 'Grounds of suspicion' : 'Red flags checked'}</h2>
          {grounds.length === 0 ? (
            <p className="flex gap-2 text-sm text-slate-700"><CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden />None of the strong warning signs were found around this alert.</p>
          ) : (
            <ul className="space-y-3">
              {grounds.map((g) => (
                <li key={g.code} className="flex items-start gap-2.5 text-sm">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden />
                  <span className="flex-1">{g.description}</span>
                  <span className={STRENGTH[g.strength] || 'chip-slate'}>{(g.strength || '').toLowerCase()}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card card-pad" aria-labelledby="risk-h">
          <div className="mb-3 flex items-center justify-between">
            <h2 id="risk-h" className="text-base font-semibold">Risk score</h2>
            <p className="text-2xl font-bold num">{Math.round(data.final_risk_score)}<span className="text-sm font-medium text-slate-500">/100</span></p>
          </div>
          <div className="space-y-2.5">
            {RISK_PARTS.map(([k, label]) => {
              const v = Number(breakdown[k] ?? 0);
              return (
                <div key={k}>
                  <div className="flex justify-between text-xs"><span className="text-slate-600">{label}</span><span className="font-semibold num">{v.toFixed(0)}</span></div>
                  <div className="mt-1 h-2 rounded-full bg-slate-100">
                    <div className={`h-2 rounded-full ${v >= 70 ? 'bg-red-500' : v >= 40 ? 'bg-amber-500' : 'bg-brand'}`} style={{ width: `${Math.min(100, v)}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-xs text-slate-500">Weighted, deterministic score. It ranks cases; it never decides a filing on its own.</p>
        </section>

        {(data.hypotheses_json || []).length > 0 && (
          <section className="card card-pad" aria-labelledby="hyp-h">
            <h2 id="hyp-h" className="mb-3 text-base font-semibold">Explanations the AI weighed</h2>
            <ul className="space-y-3">
              {(data.hypotheses_json || []).map((h: any) => {
                const evald = (data.reasoning_json?.evaluated_hypotheses || []).find((e: any) => e.hypothesis_id === h.hypothesis_id);
                const p = Number(evald?.updated_probability ?? h.probability ?? 0);
                return (
                  <li key={h.hypothesis_id}>
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <span className="font-medium">{h.title}</span>
                      <span className={h.type === 'LEGITIMATE' ? 'chip-green' : 'chip-amber'}>{h.type === 'LEGITIMATE' ? 'legitimate' : 'suspicious'}</span>
                    </div>
                    <div className="mt-1.5 h-1.5 rounded-full bg-slate-100"><div className={`h-1.5 rounded-full ${h.type === 'LEGITIMATE' ? 'bg-emerald-500' : 'bg-amber-500'}`} style={{ width: `${Math.round(p * 100)}%` }} /></div>
                    <p className="mt-1 text-xs text-slate-500 num">{Math.round(p * 100)}% likely after reviewing the evidence{evald?.status ? ` · ${evald.status.toLowerCase().replace('_', ' ')}` : ''}</p>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
};
