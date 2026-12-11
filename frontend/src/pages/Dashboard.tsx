import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Bot, Gauge, ShieldAlert, Sparkles, UserCheck } from 'lucide-react';
import { Bar, BarChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { apiClient } from '../api/client';
import { getDemoSession } from '../auth/demoAuth';
import { alertTypeLabel } from '../labels';
import { InvestigationCaseSummary } from '../types';
import { FileByChip, Kpi, PageHeader, RecommendationChip, SectionTitle, SkeletonRows } from '../components/ui';

const PATTERN_ORDER = ['STRUCTURING', 'VELOCITY_ABUSE', 'LAYERING', 'FAN_IN_AGGREGATION', 'FAN_OUT_DISPERSION', 'CYCLE_TOPOLOGY', 'UPI_MULE_CHAIN', 'MULE_ACCOUNT', 'ISOLATION_FOREST'];

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

export const Dashboard: React.FC = () => {
  const navigate = useNavigate();
  const session = getDemoSession();
  const [stats, setStats] = useState<any>(null);
  const [counts, setCounts] = useState<any>(null);
  const [auto, setAuto] = useState<any>(null);
  const [queue, setQueue] = useState<InvestigationCaseSummary[] | null>(null);
  const [evaluation, setEvaluation] = useState<any>(null);

  useEffect(() => {
    let alive = true;
    const load = () => {
      apiClient.getAlertStats().then((s) => alive && setStats(s)).catch(() => undefined);
      apiClient.getCaseCounts().then((c) => alive && setCounts(c)).catch(() => undefined);
      apiClient.getAutomationStatus().then((a) => alive && setAuto(a)).catch(() => undefined);
      apiClient.getInvestigations({ review: 'pending', order: 'urgency', limit: 6 }).then((q) => alive && setQueue(q)).catch(() => alive && setQueue([]));
    };
    load();
    apiClient.getLatestEvaluation().then((e) => alive && setEvaluation(e)).catch(() => undefined);
    const t = window.setInterval(load, 15000);
    return () => { alive = false; window.clearInterval(t); };
  }, []);

  const patterns = useMemo(() => {
    const b = stats?.alert_type_breakdown || {};
    return PATTERN_ORDER.filter((k) => b[k]).map((k) => ({ name: alertTypeLabel(k), value: b[k] }));
  }, [stats]);

  const recs = useMemo(() => {
    if (!counts) return [];
    const t = counts.str_by_tier || {};
    return [
      { name: 'STR · Tier 1', value: t.TIER_1_URGENT || 0, color: '#DC2626' },
      { name: 'STR · Tier 2', value: t.TIER_2_PRIORITY || 0, color: '#D97706' },
      { name: 'STR · Tier 3', value: t.TIER_3_ROUTINE || 0, color: '#0284C7' },
      { name: "Don't file", value: counts.by_recommendation?.NO_FILE || 0, color: '#059669' },
    ];
  }, [counts]);

  const share = auto?.ai_share;
  const aiPct = share?.ai_pct ?? null;
  const donut = aiPct === null ? [] : [{ name: 'AI', value: aiPct }, { name: 'Human', value: Math.max(0, 100 - aiPct) }];
  const firstName = session?.analystName?.split(' ')[0] ?? 'there';

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${greeting()}, ${firstName}`}
        subtitle={
          counts
            ? <>AI has investigated <b className="num">{counts.total}</b> alerts. <b className="num">{counts.pending_review}</b> cases are waiting for your review.</>
            : 'Loading your review queue…'
        }
        actions={
          <button
            className="btn-primary"
            disabled={!queue?.length}
            onClick={() => queue?.[0] && navigate(`/cases/${queue[0].case_id}`)}
          >
            Review next case <ArrowRight className="h-4 w-4" aria-hidden />
          </button>
        }
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi label="Alerts raised" value={stats ? stats.total_alerts.toLocaleString('en-IN') : '—'} hint={stats ? `${stats.total_transactions.toLocaleString('en-IN')} transactions monitored` : undefined} icon={<ShieldAlert className="h-4 w-4 text-slate-400" />} />
        <Kpi label="Investigated by AI" value={counts ? counts.total.toLocaleString('en-IN') : '—'} hint={auto ? `${auto.worker.queue.toLocaleString('en-IN')} alerts still in the AI queue` : undefined} tone="teal" icon={<Bot className="h-4 w-4 text-white/80" />} />
        <Kpi label="Waiting for your review" value={counts ? counts.pending_review.toLocaleString('en-IN') : '—'} hint="Approve or disagree" tone="amber" icon={<UserCheck className="h-4 w-4 text-amber-700" />} />
        <Kpi label="STRs recommended" value={counts ? counts.pending_str.toLocaleString('en-IN') : '—'} hint="Due within 7 working days" tone="navy" icon={<Gauge className="h-4 w-4 text-white/80" />} />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="card card-pad lg:col-span-1" aria-labelledby="split-title">
          <SectionTitle><span id="split-title">Who did the work</span></SectionTitle>
          {aiPct === null ? <SkeletonRows rows={2} /> : (
            <div className="flex items-center gap-5">
              <div className="relative h-36 w-36 shrink-0">
                <ResponsiveContainer>
                  <PieChart>
                    <Pie data={donut} dataKey="value" innerRadius={48} outerRadius={66} startAngle={90} endAngle={-270} stroke="none">
                      <Cell fill="#0F766E" />
                      <Cell fill="#F59E0B" />
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
                <div className="absolute inset-0 grid place-items-center text-center">
                  <div><p className="text-2xl font-bold num">{aiPct}%</p><p className="text-[11px] text-slate-500">AI</p></div>
                </div>
              </div>
              <div className="space-y-2 text-sm">
                <p><span className="mr-2 inline-block h-2.5 w-2.5 rounded-full bg-brand" />AI steps <b className="num">{share.ai_steps.toLocaleString('en-IN')}</b></p>
                <p><span className="mr-2 inline-block h-2.5 w-2.5 rounded-full bg-amber-500" />Human steps <b className="num">{share.human_steps.toLocaleString('en-IN')}</b></p>
                <p className="text-xs text-slate-500">Counted from the SHA-256 audit chain: every agent step, LLM call and human action is one entry.</p>
              </div>
            </div>
          )}
        </section>

        <section className="card card-pad" aria-labelledby="ai-now">
          <SectionTitle><span id="ai-now">AI right now</span></SectionTitle>
          {!auto ? <SkeletonRows rows={3} /> : (
            <dl className="space-y-3 text-sm">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-slate-600">Status</dt>
                <dd className="flex items-center gap-2 font-semibold">
                  {auto.worker.running ? <><span className="h-2 w-2 rounded-full bg-brand pulse-ring" />Investigating</> : auto.worker.queue > 0 ? 'Waiting for next sweep' : 'All alerts investigated'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3"><dt className="text-slate-600">Language model</dt>
                <dd className="font-semibold text-right">{auto.llm.enabled ? `${auto.llm.provider === 'groq' ? 'Groq' : 'Custom'} · ${auto.llm.model}` : 'Not configured (built-in logic)'}</dd></div>
              <div className="flex items-center justify-between gap-3"><dt className="text-slate-600">Planner</dt><dd className="font-semibold">{auto.worker.planner}</dd></div>
              <div className="flex items-center justify-between gap-3"><dt className="text-slate-600">LLM calls today</dt>
                <dd className="font-semibold num">{auto.llm.llm_calls_ok} ok · {auto.llm.llm_calls_fallback} fallback</dd></div>
              {auto.llm.enabled && (
                <div>
                  <div className="flex justify-between text-xs text-slate-500"><span>Daily token budget</span>
                    <span className="num">{auto.llm.tokens_used_today.toLocaleString('en-IN')} / {auto.llm.daily_token_budget.toLocaleString('en-IN')}</span></div>
                  <div className="mt-1 h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-brand" style={{ width: `${Math.min(100, (100 * auto.llm.tokens_used_today) / Math.max(1, auto.llm.daily_token_budget))}%` }} /></div>
                </div>
              )}
            </dl>
          )}
        </section>

        <section className="card card-pad" aria-labelledby="evalh">
          <SectionTitle right={<Link to="/evaluation" className="text-xs font-semibold text-brand hover:underline">Details</Link>}><span id="evalh">How accurate is the AI?</span></SectionTitle>
          {!evaluation ? <SkeletonRows rows={2} /> : (
            <div className="grid grid-cols-2 gap-3">
              {[
                ['Filing precision', evaluation.metrics_json?.filing?.precision ?? evaluation.precision_score],
                ['Filing recall', evaluation.metrics_json?.filing?.recall ?? evaluation.recall_score],
                ['Closed with written reason', evaluation.metrics_json?.filing?.alert_reduction_rate],
                ['Corrupted reports caught', evaluation.metrics_json?.fact_check?.corruption_catch_rate],
              ].map(([label, v]) => (
                <div key={label as string} className="rounded-lg bg-slate-50 p-3">
                  <p className="text-xl font-bold num">{typeof v === 'number' ? `${Math.round(v * 100)}%` : '—'}</p>
                  <p className="text-xs text-slate-600">{label}</p>
                </div>
              ))}
              <p className="col-span-2 text-xs text-slate-500">Measured on held-out synthetic alerts the AI never saw.</p>
            </div>
          )}
        </section>
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <section className="card card-pad lg:col-span-3" aria-labelledby="queue-title">
          <SectionTitle right={<Link to="/cases" className="text-xs font-semibold text-brand hover:underline">All cases</Link>}><span id="queue-title">Next up for review</span></SectionTitle>
          {!queue ? <SkeletonRows /> : queue.length === 0 ? (
            <p className="text-sm text-slate-600">Nothing waiting. The AI will add cases here as it finishes them.</p>
          ) : (
            <ul className="divide-y divide-line">
              {queue.map((c) => (
                <li key={c.case_id}>
                  <Link to={`/cases/${c.case_id}`} className="-mx-2 flex flex-wrap items-center gap-3 rounded-lg px-2 py-3 hover:bg-slate-50">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-ink">{c.subject_name || c.case_id}</p>
                      <p className="truncate text-xs text-slate-600">{c.headline}</p>
                    </div>
                    <RecommendationChip decision={c.filing_decision} tier={c.filing_tier} />
                    <FileByChip fileBy={c.file_by} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card card-pad lg:col-span-2" aria-labelledby="rec-title">
          <SectionTitle><span id="rec-title">AI recommendations</span></SectionTitle>
          {!counts ? <SkeletonRows rows={3} /> : (
            <div className="h-56">
              <ResponsiveContainer>
                <BarChart data={recs} layout="vertical" margin={{ left: 10, right: 20 }}>
                  <XAxis type="number" hide />
                  <YAxis type="category" dataKey="name" width={90} tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                  <Tooltip cursor={{ fill: '#F1F5F9' }} />
                  <Bar dataKey="value" radius={[0, 6, 6, 0]} barSize={22} label={{ position: 'right', fontSize: 12, fill: '#0F172A' }}>
                    {recs.map((r) => <Cell key={r.name} fill={r.color} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      <section className="card card-pad" aria-labelledby="pat-title">
        <SectionTitle right={<span className="text-xs text-slate-500">The 7 AML patterns + ML anomalies</span>}><span id="pat-title">Alerts by pattern</span></SectionTitle>
        {!stats ? <SkeletonRows rows={3} /> : (
          <div className="h-64">
            <ResponsiveContainer>
              <BarChart data={patterns} margin={{ bottom: 40 }}>
                <XAxis dataKey="name" interval={0} angle={-20} textAnchor="end" height={60} tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                <Tooltip cursor={{ fill: '#F1F5F9' }} />
                <Bar dataKey="value" fill="#1B3F70" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
        <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-500"><Sparkles className="h-3.5 w-3.5 text-brand" />Every alert is queued for the AI agents automatically. You only review the finished cases.</p>
      </section>
    </div>
  );
};

export default Dashboard;
