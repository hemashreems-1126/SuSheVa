import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { RefreshCw, ArrowRight } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { apiClient } from '../api/client';
import { AlertStatsSummary, InvestigationCaseSummary, EvaluationMetric, Alert } from '../types';
import { FilingBadge } from '../components/FilingBadge';
import { alertTypeLabel, byReviewOrder, REVIEW_LABEL } from '../labels';

const SEVERITY_ORDER = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const;
const SEVERITY_META: Record<string, { label: string; fillClass: string; swatchClass: string }> = {
  CRITICAL: { label: 'Critical', fillClass: 'bg-black', swatchClass: 'bg-black border-2 border-black' },
  HIGH: {
    label: 'High',
    fillClass: 'bw-hatch-dense border-l-2 border-black',
    swatchClass: 'bw-hatch-dense border-2 border-black',
  },
  MEDIUM: {
    label: 'Medium',
    fillClass: 'bw-dots border-l-2 border-black',
    swatchClass: 'bw-dots border-2 border-black',
  },
  LOW: {
    label: 'Low',
    fillClass: 'bg-white border-l-2 border-black',
    swatchClass: 'bg-white border-2 border-black',
  },
};

export const Dashboard: React.FC = () => {
  const navigate = useNavigate();
  const [stats, setStats] = useState<AlertStatsSummary | null>(null);
  const [cases, setCases] = useState<InvestigationCaseSummary[]>([]);
  const [evaluation, setEvaluation] = useState<EvaluationMetric | null>(null);
  const [priorityAlerts, setPriorityAlerts] = useState<Alert[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [statsData, casesData, alertData] = await Promise.all([
        apiClient.getAlertStats(),
        apiClient.getInvestigations({ limit: 50 }),
        apiClient.getAlerts({ limit: 8 }),
      ]);
      setStats(statsData);
      setCases(casesData);
      setPriorityAlerts(alertData.filter((a) => !['CLOSED', 'INVESTIGATING'].includes(a.status)).slice(0, 5));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
    apiClient.getLatestEvaluation().then(setEvaluation).catch(() => setEvaluation(null));
  }, [loadData]);

  const sortedCases = [...cases].sort(byReviewOrder);
  const pendingReview = sortedCases.filter((c) => !c.analyst_review);
  const topQueue = sortedCases.slice(0, 6);
  const recentCases = [...cases].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 4);

  const typeData = stats
    ? Object.entries(stats.alert_type_breakdown)
        .map(([code, count]) => ({ name: alertTypeLabel(code), count }))
        .sort((a, b) => b.count - a.count)
    : [];

  const totalSeverity = stats
    ? SEVERITY_ORDER.reduce((sum, s) => sum + (stats.severity_breakdown?.[s] || 0), 0)
    : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b-2 border-dashed border-black">
        <div>
          <span className="inline-block font-mono text-[10px] font-bold uppercase tracking-widest px-3 py-0.5 rounded-full border-2 border-black bg-white mb-1.5">
            SUSHEVA BANK · AML OPERATIONS
          </span>
          <h1 className="font-display text-2xl font-bold uppercase tracking-tight">Overview</h1>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="px-4 py-2 bg-white text-black font-mono text-xs font-bold uppercase brutal-btn hover:bg-black hover:text-white inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() =>
              pendingReview.length > 0
                ? navigate(`/investigations/${pendingReview[0].case_id}`)
                : navigate('/investigations')
            }
            className="px-5 py-2 bg-black text-white font-mono text-xs font-bold uppercase brutal-btn hover:bg-white hover:text-black inline-flex items-center gap-1.5"
          >
            <span>
              {pendingReview.length > 0 ? `Review next (${pendingReview.length})` : 'Open cases'}
            </span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {error && (
        <div className="px-5 py-3 rounded-full border-2 border-black bg-black text-white font-mono text-xs flex items-center justify-between gap-3">
          <span>[ERROR] Could not load overview data: {error}</span>
          <button
            type="button"
            onClick={loadData}
            className="px-3.5 py-1 rounded-full border border-white bg-white text-black font-bold uppercase shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Rounded KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <button type="button" onClick={() => navigate('/alerts')} className="brutal-card p-5 text-left hover:bg-black hover:text-white transition-colors">
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider">Total alerts</div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-3xl font-bold font-mono tabular-nums">
              {stats ? stats.total_alerts.toLocaleString('en-IN') : '—'}
            </span>
            <span className="text-[11px] font-mono tabular-nums px-2.5 py-0.5 rounded-full border border-black">
              {stats?.pending_alerts ?? 0} pending
            </span>
          </div>
        </button>

        <button type="button" onClick={() => navigate('/investigations')} className="brutal-card p-5 text-left hover:bg-black hover:text-white transition-colors">
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider">Cases investigated</div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-3xl font-bold font-mono tabular-nums">
              {stats ? stats.total_cases_investigated.toLocaleString('en-IN') : '—'}
            </span>
            <span className="text-[11px] font-mono font-bold tabular-nums px-2.5 py-0.5 rounded-full bg-black text-white">
              {pendingReview.length} waiting
            </span>
          </div>
        </button>

        <button type="button" onClick={() => navigate('/alerts')} className="rounded-3xl border-2 border-black shadow-brutal bg-black text-white p-5 text-left hover:bg-white hover:text-black transition-colors">
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider">Critical alerts</div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-3xl font-bold font-mono tabular-nums">
              {stats ? (stats.severity_breakdown?.CRITICAL || 0).toLocaleString('en-IN') : '—'}
            </span>
            <span className="text-[11px] font-mono tabular-nums px-2.5 py-0.5 rounded-full border border-white">
              {stats?.severity_breakdown?.HIGH || 0} high
            </span>
          </div>
        </button>

        <button type="button" onClick={() => navigate('/entities')} className="brutal-card p-5 text-left hover:bg-black hover:text-white transition-colors">
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider">Ledger coverage</div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-3xl font-bold font-mono tabular-nums">
              {stats ? stats.total_transactions.toLocaleString('en-IN') : '—'}
            </span>
            <span className="text-[11px] font-mono tabular-nums px-2.5 py-0.5 rounded-full border border-black">
              {stats ? stats.total_customers.toLocaleString('en-IN') : 0} cust.
            </span>
          </div>
        </button>
      </div>

      {/* Latest Benchmark Strip */}
      {evaluation?.metrics_json && (
        <div className="brutal-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b-2 border-dashed border-black">
            <div className="font-mono text-xs flex flex-wrap items-center gap-2">
              <span className="px-3 py-0.5 rounded-full bg-black text-white font-bold uppercase text-[10px]">
                LATEST EVALUATION
              </span>
              <span>
                {evaluation.metrics_json.filing.cases_investigated} ALERTS · {evaluation.metrics_json.dataset}
              </span>
            </div>
            <button
              type="button"
              onClick={() => navigate('/evaluation')}
              className="font-mono text-xs font-bold uppercase px-3 py-1 rounded-full border-2 border-black hover:bg-black hover:text-white transition-colors inline-flex items-center gap-1"
            >
              Full report <ArrowRight className="h-3 w-3" />
            </button>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-4">
            <div>
              <div className="text-xl font-bold font-mono tabular-nums">
                {(evaluation.metrics_json.filing.precision * 100).toFixed(0)}% /{' '}
                {(evaluation.metrics_json.filing.recall * 100).toFixed(0)}%
              </div>
              <div className="font-mono text-[11px] uppercase mt-0.5">Filing precision / recall</div>
            </div>
            <div>
              <div className="text-xl font-bold font-mono tabular-nums">
                {(evaluation.metrics_json.filing.alert_reduction_rate * 100).toFixed(0)}%
              </div>
              <div className="font-mono text-[11px] uppercase mt-0.5">Closed with written memo</div>
            </div>
            <div>
              <div className="text-xl font-bold font-mono tabular-nums">
                {(evaluation.metrics_json.fact_check.genuine_reports_ready * 100).toFixed(0)}%
              </div>
              <div className="font-mono text-[11px] uppercase mt-0.5">Reports ledger-verified</div>
            </div>
            <div>
              <div className="text-xl font-bold font-mono tabular-nums">
                {(evaluation.metrics_json.fact_check.corruption_catch_rate * 100).toFixed(0)}%
              </div>
              <div className="font-mono text-[11px] uppercase mt-0.5">Corrupted reports caught</div>
            </div>
          </div>
        </div>
      )}

      {/* Priority Review Queue Table */}
      <section className="brutal-card overflow-hidden">
        <div className="px-6 py-4 border-b-2 border-black bg-black text-white flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-bold uppercase tracking-wide">Priority review queue</h2>
            <p className="font-mono text-[11px] opacity-90">Unreviewed and most urgent cases first</p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/investigations')}
            className="font-mono text-xs font-bold uppercase border-2 border-white rounded-full px-3.5 py-1 hover:bg-white hover:text-black transition-colors inline-flex items-center gap-1"
          >
            All cases ({cases.length}) <ArrowRight className="h-3 w-3" />
          </button>
        </div>

        {loading && topQueue.length === 0 ? (
          <div className="p-8 text-center font-mono text-xs">LOADING CASES…</div>
        ) : topQueue.length === 0 ? (
          <div className="p-8 text-center font-mono text-xs">
            NO INVESTIGATED CASES YET.{' '}
            <button type="button" onClick={() => navigate('/alerts')} className="font-bold underline">
              GO TO ALERTS
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b-2 border-black bg-white font-mono uppercase tracking-wider text-[11px]">
                  <th className="py-3 px-6 font-bold">Subject</th>
                  <th className="py-3 px-4 font-bold">Recommendation</th>
                  <th className="py-3 px-4 font-bold">Primary finding</th>
                  <th className="py-3 px-4 font-bold">Review</th>
                  <th className="py-3 px-6 text-right font-bold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y-2 divide-black">
                {topQueue.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => navigate(`/investigations/${c.case_id}`)}
                    className="hover:bg-black hover:text-white cursor-pointer transition-colors"
                  >
                    <td className="py-3.5 px-6 whitespace-nowrap">
                      <div className="font-bold">{c.subject_name || c.case_id}</div>
                      <div className="text-[11px] font-mono opacity-80">{c.case_id}</div>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <FilingBadge decision={c.filing_decision} tier={c.filing_tier} />
                    </td>
                    <td className="py-3.5 px-4 max-w-md truncate">{c.headline || '—'}</td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      {c.analyst_review ? (
                        <span className="font-mono text-[11px] font-bold uppercase px-2.5 py-0.5 rounded-full border border-current">
                          {REVIEW_LABEL[c.analyst_review] ?? c.analyst_review}
                        </span>
                      ) : (
                        <span className="font-mono text-[11px] font-bold uppercase px-2.5 py-0.5 rounded-full border border-current border-dashed">
                          NEEDS REVIEW
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-6 text-right whitespace-nowrap font-mono font-bold uppercase">
                      OPEN →
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="brutal-card overflow-hidden">
        <div className="px-6 py-4 border-b-2 border-black flex items-center justify-between gap-3">
          <div><h2 className="font-display text-sm font-bold uppercase tracking-wide">Open priority alerts</h2><p className="font-mono text-[11px]">Highest ranked alerts not closed or under investigation</p></div>
          <button type="button" onClick={() => navigate('/alerts')} className="font-mono text-xs font-bold uppercase underline">Alert inbox →</button>
        </div>
        {priorityAlerts.length ? <ul className="divide-y-2 divide-black">{priorityAlerts.map((a) => <li key={a.alert_id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"><span><b className="font-mono text-xs">{a.alert_id}</b><span className="ml-2 text-xs">{a.entity_id} · {alertTypeLabel(a.alert_type)}</span><span className="ml-2 font-mono text-[10px] font-bold">{a.severity}</span></span><button type="button" onClick={() => navigate(`/alerts?search=${encodeURIComponent(a.alert_id)}`)} className="font-mono text-[10px] font-bold uppercase underline">Review alert</button></li>)}</ul> : <p className="p-5 font-mono text-xs">No open alerts in the loaded records. This list reflects at most eight highest-ranked alerts.</p>}
      </section>

      <section className="brutal-card overflow-hidden">
        <div className="px-6 py-4 border-b-2 border-black flex items-center justify-between gap-3"><div><h2 className="font-display text-sm font-bold uppercase tracking-wide">Recent investigations</h2><p className="font-mono text-[11px]">Latest case records available</p></div><button type="button" onClick={() => navigate('/audit')} className="font-mono text-xs font-bold uppercase underline">Audit trail →</button></div>
        {recentCases.length ? <ul className="divide-y-2 divide-black">{recentCases.map((c) => <li key={c.case_id}><button type="button" onClick={() => navigate(`/investigations/${c.case_id}`)} className="w-full px-5 py-3 text-left flex flex-wrap justify-between items-center gap-2 hover:bg-black hover:text-white"><span><b className="font-mono text-xs">{c.case_id}</b><span className="ml-2 text-xs">{c.subject_name || c.alert_id} · {c.final_risk_band} · {c.final_decision}</span></span><span className="font-mono text-[10px]">{new Date(c.created_at).toLocaleString()}</span></button></li>)}</ul> : <p className="p-5 font-mono text-xs">No investigation records available.</p>}
      </section>

      {/* Monitoring Breakdown: Rounded Pill Bar Chart + Pill Severity Meter */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 brutal-card p-6 space-y-4">
          <div className="border-b-2 border-dashed border-black pb-2.5">
            <h2 className="font-display text-sm font-bold uppercase tracking-wide">
              Alerts by detection pattern
            </h2>
            <p className="font-mono text-[11px]">India AML rules and Isolation Forest triggers</p>
          </div>

          {typeData.length === 0 ? (
            <div className="h-56 flex items-center justify-center font-mono text-xs">
              NO ALERT BREAKDOWN AVAILABLE.
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={typeData}
                  layout="vertical"
                  margin={{ top: 4, right: 20, left: 10, bottom: 4 }}
                >
                  <XAxis type="number" stroke="#000000" fontSize={11} tickLine={false} />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={175}
                    stroke="#000000"
                    fontSize={11}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(0,0,0,0.06)' }}
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      border: '2px solid #000000',
                      borderRadius: '16px',
                      boxShadow: '3px 3px 0px #000000',
                      fontSize: '12px',
                      fontFamily: "'Comic Relief', sans-serif",
                      color: '#000000',
                    }}
                    formatter={(value: number) => [`${value} ALERTS`, 'COUNT']}
                  />
                  <Bar dataKey="count" barSize={16} radius={[0, 999, 999, 0]}>
                    {typeData.map((entry) => (
                      <Cell key={entry.name} fill="#000000" />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="lg:col-span-5 brutal-card p-6 flex flex-col justify-between space-y-5">
          <div className="border-b-2 border-dashed border-black pb-2.5">
            <h2 className="font-display text-sm font-bold uppercase tracking-wide">
              Pre-investigation severity
            </h2>
            <p className="font-mono text-[11px]">Initial triage distribution</p>
          </div>

          {totalSeverity === 0 ? (
            <div className="py-10 text-center font-mono text-xs">NO ALERTS RECORDED.</div>
          ) : (
            <div className="space-y-5">
              {/* Pill-shaped Patterned Proportional Bar */}
              <div className="h-6 w-full rounded-full border-2 border-black bg-white overflow-hidden flex">
                {SEVERITY_ORDER.map((sev) => {
                  const count = stats?.severity_breakdown?.[sev] || 0;
                  if (count === 0) return null;
                  const widthPct = (count / totalSeverity) * 100;
                  return (
                    <div
                      key={sev}
                      className={SEVERITY_META[sev].fillClass}
                      style={{ width: `${widthPct}%` }}
                      title={`${SEVERITY_META[sev].label}: ${count} (${widthPct.toFixed(1)}%)`}
                    />
                  );
                })}
              </div>

              <div className="space-y-2">
                {SEVERITY_ORDER.map((sev) => {
                  const count = stats?.severity_breakdown?.[sev] || 0;
                  const pct = totalSeverity > 0 ? (count / totalSeverity) * 100 : 0;
                  return (
                    <div
                      key={sev}
                      className="px-3.5 py-2 rounded-full border-2 border-black flex items-center justify-between text-xs font-mono"
                    >
                      <span className="flex items-center gap-2.5 font-bold uppercase">
                        <span className={`h-3.5 w-3.5 rounded-full inline-block ${SEVERITY_META[sev].swatchClass}`} />
                        {SEVERITY_META[sev].label}
                      </span>
                      <span className="tabular-nums font-bold">
                        {count} <span className="font-normal ml-1">({pct.toFixed(0)}%)</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between font-mono text-xs pt-2">
            <span className="uppercase">Raw queue</span>
            <button
              type="button"
              onClick={() => navigate('/alerts')}
              className="font-bold uppercase px-3 py-1 rounded-full border-2 border-black hover:bg-black hover:text-white transition-colors"
            >
              Inspect alerts →
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
