import React from 'react';
import { InvestigationCaseDetail } from '../types';
import { NetworkGraphView } from './NetworkGraphView';
import { TIER_LABEL } from '../labels';

/** Pure B&W Rounded Neo-Brutalist Case Summary. */
export const CaseSummary: React.FC<{ caseData: InvestigationCaseDetail }> = ({ caseData }) => {
  const report = caseData.sar_narrative_json || {};
  const decision = report.filing_decision || {};
  const verification = report.verification || {};
  const claims: any[] = report.claims || [];
  const claimStatus: Record<string, string> = Object.fromEntries(claims.map((c) => [c.claim_id, c.status]));
  const isStr = decision.decision === 'FILE_STR';
  const blocked = verification.approval_status === 'BLOCKED_UNVERIFIED_CLAIMS';
  const grounds: any[] = report.grounds_of_suspicion || [];
  const graphData = caseData.subagent_evidence_json?.graph_data || {};

  if (!decision.decision) {
    return (
      <div className="p-6 brutal-card text-sm font-mono">
        This case was created by an older version and has no structured summary. Inspect “STR / Memo draft” or
        “Technical details”.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Recommendation Banner */}
      <div
        className={`p-6 rounded-3xl border-2 border-black shadow-brutal ${
          isStr ? 'bg-black text-white' : 'bg-white text-black'
        }`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`font-mono text-[11px] font-bold uppercase px-3 py-0.5 rounded-full border-2 ${
              isStr ? 'border-white bg-white text-black' : 'border-black bg-black text-white'
            }`}
          >
            {isStr ? 'ACTION: FILE STR' : 'ACTION: NO FILE'}
          </span>
          {decision.tier && (
            <span
              className={`font-mono text-[11px] font-bold uppercase px-3 py-0.5 rounded-full border ${
                isStr ? 'border-white' : 'border-black'
              }`}
            >
              {TIER_LABEL[decision.tier] ?? decision.tier}
            </span>
          )}
        </div>
        <h3 className="font-display text-lg font-bold uppercase tracking-tight mt-2.5">
          {isStr ? 'Recommendation: File STR with FIU-IND' : 'Recommendation: Do not file — close with written memo'}
        </h3>
        {decision.recommended_action && (
          <p className="text-sm mt-1 opacity-90">{decision.recommended_action}</p>
        )}
      </div>

      {/* Grounds + Evidence-linked claims */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="brutal-card p-6 space-y-3.5">
          <div className="flex items-center justify-between border-b-2 border-dashed border-black pb-2.5">
            <h3 className="font-mono text-xs font-bold uppercase tracking-wider">
              {isStr ? 'Grounds of suspicion' : 'Reasons for closure'}
            </h3>
            <span className="font-mono text-[11px] font-bold tabular-nums px-2.5 py-0.5 rounded-full border border-black">
              {isStr ? grounds.length : (decision.reasons || []).length}
            </span>
          </div>
          <ul className="space-y-2.5">
            {isStr
              ? grounds.map((g, i) => {
                  const ok = !g.claim_id || claimStatus[g.claim_id] === 'VERIFIED';
                  return (
                    <li key={i} className="flex items-start gap-2.5 text-sm leading-snug">
                      <span
                        className={`mt-0.5 h-5 w-5 rounded-full font-mono text-[10px] font-bold border-2 border-black flex items-center justify-center shrink-0 ${
                          ok ? 'bg-white text-black' : 'bg-black text-white'
                        }`}
                      >
                        {ok ? '✓' : '✕'}
                      </span>
                      <span>{g.description}</span>
                    </li>
                  );
                })
              : (decision.reasons || []).map((r: string, i: number) => (
                  <li key={i} className="flex items-start gap-2.5 text-sm leading-snug">
                    <span className="mt-0.5 h-5 w-5 rounded-full font-mono text-[10px] font-bold border-2 border-black bg-white text-black flex items-center justify-center shrink-0">
                      ✓
                    </span>
                    <span>{r}</span>
                  </li>
                ))}
          </ul>
        </section>

        <section className="brutal-card p-6 space-y-3.5">
          <div className="flex items-center justify-between gap-2 border-b-2 border-dashed border-black pb-2.5">
            <h3 className="font-mono text-xs font-bold uppercase tracking-wider">Ledger-verified facts</h3>
            <span
              className={`font-mono text-[11px] font-bold tabular-nums px-3 py-0.5 rounded-full border border-black ${
                blocked ? 'bg-black text-white' : 'bg-white text-black'
              }`}
            >
              {verification.verified_claims}/{verification.total_claims} VERIFIED
            </span>
          </div>
          <ul className="space-y-2.5">
            {claims.map((c) => {
              const ok = c.status === 'VERIFIED';
              return (
                <li key={c.claim_id} className="flex items-start gap-2.5 text-sm leading-snug">
                  <span
                    className={`mt-0.5 h-5 w-5 rounded-full font-mono text-[10px] font-bold border-2 border-black flex items-center justify-center shrink-0 ${
                      ok ? 'bg-white text-black' : 'bg-black text-white'
                    }`}
                  >
                    {ok ? '✓' : '✕'}
                  </span>
                  <div className="flex-1 min-w-0">
                    <span>{c.text}</span>
                    <span className="ml-2 font-mono text-[10px] font-bold px-2 py-0.5 rounded-full border border-black">
                      {c.evidence_ids?.length ?? 0} rec
                    </span>
                    {!ok &&
                      (c.verification_notes || []).map((n: string, i: number) => (
                        <span
                          key={i}
                          className="block font-mono text-xs font-bold bg-black text-white px-3 py-1 rounded-xl mt-1"
                        >
                          [!] {n}
                        </span>
                      ))}
                  </div>
                </li>
              );
            })}
          </ul>
          {blocked && (
            <div className="px-4 py-2.5 rounded-2xl border-2 border-black bg-black text-white font-mono text-xs">
              [APPROVAL BLOCKED] One or more claims failed ledger verification.
            </div>
          )}
        </section>
      </div>

      {/* Money Flow Network */}
      {graphData.nodes?.length > 0 && (
        <section className="brutal-card p-6 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-dashed border-black pb-2.5">
            <h3 className="font-mono text-xs font-bold uppercase tracking-wider">
              Money-flow network (2-hop)
            </h3>
            <span className="font-mono text-[11px] px-3 py-0.5 rounded-full border border-black">
              ARROW WIDTH = INR VOLUME
            </span>
          </div>
          <NetworkGraphView graphData={graphData} />
        </section>
      )}
    </div>
  );
};
