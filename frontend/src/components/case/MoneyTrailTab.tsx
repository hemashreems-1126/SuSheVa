import React, { useEffect, useState } from 'react';
import { ArrowRight, RefreshCcw, Repeat } from 'lucide-react';
import { apiClient } from '../../api/client';
import { InvestigationCaseDetail } from '../../types';
import { NetworkGraphView } from '../NetworkGraphView';
import { inr, SectionTitle } from '../ui';

export const MoneyTrailTab: React.FC<{ data: InvestigationCaseDetail; subject?: string }> = ({ data, subject }) => {
  const graph = data.subagent_evidence_json?.graph_data || {};
  const [flow, setFlow] = useState<any>(null);
  const [flowErr, setFlowErr] = useState<string | null>(null);
  const [cycles, setCycles] = useState<any>(null);
  const [timeline, setTimeline] = useState<any[] | null>(null);

  useEffect(() => {
    if (!subject) return;
    setFlow(null); setCycles(null); setTimeline(null);
    apiClient.reconstructFundFlow({ account_id: subject, max_hops: 4 }).then(setFlow).catch((e) => setFlowErr(e.message));
    apiClient.getCircularFlows({ account_id: subject, limit: 5 }).then(setCycles).catch(() => setCycles({ cycles: [], total_cycles_detected: 0 }));
    apiClient.getTimeline({ case_id: data.case_id }).then((t: any) => setTimeline(Array.isArray(t) ? t : t?.events || [])).catch(() => setTimeline([]));
  }, [subject, data.case_id]);

  const s = flow?.summary;

  return (
    <div className="space-y-6">
      <section className="card card-pad">
        <SectionTitle right={<span className="text-xs text-slate-500">Subject {subject}</span>}>Who paid whom</SectionTitle>
        <NetworkGraphView graphData={graph} />
      </section>

      <div className="grid gap-6 lg:grid-cols-5">
        <section className="card card-pad lg:col-span-3">
          <SectionTitle right={<span className="chip-slate">Amount-conserving · up to 4 hops</span>}>Where the money went</SectionTitle>
          {flowErr ? <p className="text-sm text-slate-600">{flowErr}</p> : !s ? <div className="space-y-2"><div className="skeleton h-16" /><div className="skeleton h-24" /></div> : (
            <>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                {[
                  ['Starting amount', inr(s.original_amount, 2)],
                  ['Moved on', inr(s.traced_downstream_amount, 2)],
                  ['Stayed / untraced', inr(s.untraced_or_retained_amount, 2)],
                  ['Paths · splits', `${s.path_count} · ${s.split_events_count}`],
                ].map(([l, v]) => (
                  <div key={l} className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">{l}</p><p className="mt-1 font-bold num">{v}</p></div>
                ))}
              </div>
              {flow.origin_transaction && (
                <p className="mt-3 text-xs text-slate-600">
                  Traced from <span className="font-mono">{flow.origin_transaction.txn_id}</span>: {flow.origin_transaction.sender_account_id} <ArrowRight className="inline h-3 w-3" /> {flow.origin_transaction.receiver_account_id}
                </p>
              )}
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs text-slate-500"><th className="py-2 font-semibold">Final destination</th><th className="py-2 text-right font-semibold">Attributed amount</th></tr></thead>
                  <tbody className="divide-y divide-line">
                    {(flow.terminal_accounts || []).slice(0, 6).map((t: any) => (
                      <tr key={t.account_id}><td className="py-2 font-mono text-xs">{t.account_id}</td><td className="py-2 text-right num">{inr(t.attributed_amount, 2)}</td></tr>
                    ))}
                    {(flow.terminal_accounts || []).length === 0 && <tr><td colSpan={2} className="py-3 text-slate-500">The money did not move further within the window.</td></tr>}
                  </tbody>
                </table>
              </div>
              {s.has_uncertain_attributions && <p className="mt-3 rounded-lg bg-amber-50 p-2.5 text-xs text-amber-900">Some hops mixed money from several sources, so these amounts are estimates, not proof of ownership.</p>}
            </>
          )}
        </section>

        <section className="card card-pad lg:col-span-2">
          <SectionTitle right={cycles ? <span className="chip-slate">{cycles.total_cycles_detected} found</span> : null}>Money that came back</SectionTitle>
          {!cycles ? <div className="skeleton h-24" /> : cycles.cycles.length === 0 ? (
            <p className="flex items-center gap-2 text-sm text-slate-600"><RefreshCcw className="h-4 w-4" aria-hidden />No loops found within 72 hours.</p>
          ) : (
            <ul className="space-y-3">
              {cycles.cycles.map((c: any) => (
                <li key={c.cycle_id} className="rounded-lg border border-line p-3">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-red-700"><Repeat className="h-3.5 w-3.5" aria-hidden />{c.cycle_id} · {c.duration_hours}h</p>
                  <p className="mt-1 break-words font-mono text-[11px] text-slate-700">{(c.accounts_involved || []).join(' → ')}</p>
                  <p className="mt-1 text-xs text-slate-500 num">Turnover {inr(c.total_transaction_amount, 2)}</p>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs text-slate-500">A loop is a lead, not proof: refunds and settlements can look the same.</p>
        </section>
      </div>

      <section className="card card-pad">
        <SectionTitle>Timeline</SectionTitle>
        {!timeline ? <div className="skeleton h-24" /> : timeline.length === 0 ? <p className="text-sm text-slate-600">No timeline events recorded.</p> : (
          <ol className="relative ml-2 space-y-4 border-l border-line pl-5">
            {timeline.slice(0, 25).map((e: any, i: number) => (
              <li key={i}>
                <span className="absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full bg-navy-700" aria-hidden />
                <p className="text-xs text-slate-500 num">{e.timestamp ? new Date(e.timestamp).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : ''}</p>
                <p className="text-sm font-semibold">{e.title}</p>
                {e.description && <p className="text-sm text-slate-600">{e.description}</p>}
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
};
