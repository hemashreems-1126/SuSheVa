import { RiskAnomalyPage } from './RiskAnomalyPage';
import React, { useCallback, useEffect, useState } from 'react';
import { Play } from 'lucide-react';
import { apiClient, isOffline, subscribeOffline } from '../api/client';
import { EvaluationMetric } from '../types';
import { alertTypeLabel } from '../labels';

const pct = (x?: number) => (x === undefined || x === null ? '—' : `${(x * 100).toFixed(1)}%`);
const humanize = (s: string) => s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

const StatCell: React.FC<{
  title: string;
  value: string;
  hint?: string;
  inverted?: boolean;
}> = ({ title, value, hint, inverted = false }) => (
  <div
    className={`p-5 rounded-3xl border-2 border-black shadow-brutal-sm ${
      inverted ? 'bg-black text-white' : 'bg-white text-black'
    }`}
  >
    <div className="font-mono text-[10px] font-bold uppercase tracking-wider">{title}</div>
    <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums">{value}</div>
    {hint && <div className="text-[11px] mt-1 leading-snug opacity-85">{hint}</div>}
  </div>
);

export const EvaluationPage: React.FC = () => {
  const [ev, setEv] = useState<EvaluationMetric | null>(null);
  const [history, setHistory] = useState<EvaluationMetric[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [offline, setOffline] = useState(isOffline());

  useEffect(() => subscribeOffline(setOffline), []);

  const loadLatest = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [latest, runs] = await Promise.all([apiClient.getLatestEvaluation(), apiClient.getEvaluationHistory()]);
      setEv(latest);
      setHistory(runs);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLatest();
  }, [loadLatest]);

  const run = async () => {
    setRunning(true);
    setError(null);
    try {
      const result = await apiClient.triggerEvaluation('TEST', 42, 120);
      setEv(result);
      setHistory(await apiClient.getEvaluationHistory());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  const m = ev?.metrics_json;

  return (
    <div className="space-y-7">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b-2 border-dashed border-black">
        <div>
          <span className="inline-block font-mono text-[10px] font-bold uppercase tracking-widest px-3 py-0.5 rounded-full border-2 border-black bg-white mb-1.5">
            SUSHEVA BANK · MODEL VALIDATION
          </span>
          <h1 className="font-display text-2xl font-bold uppercase tracking-tight">Evaluation</h1>
          <p className="font-mono text-xs mt-1 max-w-2xl">
            MEASURED END-TO-END ON HELD-OUT ALERTS ACROSS DETECTION, FILING, AND CORRUPTION TESTS
          </p>
        </div>
        <button
          type="button"
          onClick={run}
          disabled={running || offline}
          title={offline ? 'Unavailable in offline snapshot mode' : 'Run held-out evaluation'}
          className="px-5 py-2.5 bg-black text-white font-mono text-xs font-bold uppercase brutal-btn hover:bg-white hover:text-black disabled:opacity-40 inline-flex items-center gap-1.5 self-start sm:self-auto"
        >
          <Play className="h-3.5 w-3.5 fill-current" />
          {running ? 'Running on 120 alerts…' : 'Run evaluation (120)'}
        </button>
      </div>

      {error && (
        <div className="px-5 py-3 rounded-full border-2 border-black bg-black text-white font-mono text-xs flex items-center justify-between gap-3">
          <span>[EVALUATION ERROR] {error}</span>
          <button
            type="button"
            onClick={loadLatest}
            className="px-3.5 py-1 rounded-full border border-white bg-white text-black font-bold uppercase"
          >
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="p-12 text-center font-mono text-xs">LOADING EVALUATION RESULTS…</div>
      ) : !m ? (
        <div className="p-12 text-center font-mono text-xs border-2 border-dashed border-black rounded-3xl bg-white">
          NO STAGED EVALUATION RECORDED YET. RUN AN EVALUATION TO GENERATE METRICS.
        </div>
      ) : (
        <>
          <section className="brutal-card p-5 space-y-3">
            <div><h2 className="font-display font-bold uppercase">Reading these results</h2><p className="text-xs mt-1">Precision answers “of the cases flagged, how many were correct?” Recall answers “of the suspicious cases, how many were caught?” A false positive is a benign case flagged; a false negative is a suspicious case missed. Results describe the selected held-out dataset, not live performance guarantees.</p></div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 font-mono text-xs"><div className="rounded-xl border-2 border-black p-3"><b>True positives</b><div>{m?.filing.confusion.true_positives}</div></div><div className="rounded-xl border-2 border-black p-3"><b>False positives</b><div>{m?.filing.confusion.false_positives}</div></div><div className="rounded-xl border-2 border-black p-3"><b>False negatives</b><div>{m?.filing.confusion.false_negatives}</div></div><div className="rounded-xl border-2 border-black p-3"><b>True negatives</b><div>{m?.filing.confusion.true_negatives}</div></div></div>
          </section>
          {history.length > 0 && <section className="brutal-card overflow-hidden"><div className="px-5 py-3 bg-black text-white"><h2 className="font-display font-bold uppercase">Evaluation history</h2><p className="font-mono text-[10px]">Compare held-out runs; changing dataset or split can change the results.</p></div><div className="overflow-x-auto"><table className="w-full text-xs"><thead><tr className="text-left font-mono uppercase border-b-2 border-black"><th className="p-3">Run</th><th className="p-3">Dataset · split</th><th className="p-3 text-right">Precision</th><th className="p-3 text-right">Recall</th><th className="p-3 text-right">F1</th><th className="p-3 text-right">FP / FN</th></tr></thead><tbody className="divide-y-2 divide-black">{history.map((run) => <tr key={run.run_id}><td className="p-3"><span className="font-mono font-bold">{run.run_id}</span><span className="block text-[10px]">{new Date(run.timestamp).toLocaleString()}</span></td><td className="p-3">{run.metrics_json?.dataset || run.dataset_name || 'Unknown'} · {run.metrics_json?.split || run.split_type}</td><td className="p-3 text-right font-mono">{pct(run.metrics_json?.filing.precision ?? run.precision_score)}</td><td className="p-3 text-right font-mono">{pct(run.metrics_json?.filing.recall ?? run.recall_score)}</td><td className="p-3 text-right font-mono">{(run.metrics_json?.filing.f1 ?? run.f1_score).toFixed(3)}</td><td className="p-3 text-right font-mono">{run.metrics_json?.filing.confusion.false_positives ?? run.false_positives} / {run.metrics_json?.filing.confusion.false_negatives ?? run.false_negatives}</td></tr>)}</tbody></table></div></section>}
          <div className="p-5 brutal-card font-mono text-xs space-y-1.5">
            <div>
              <strong>DATASET:</strong> {m.dataset} / <strong>SPLIT:</strong> HELD-OUT {m.split} /{' '}
              <span>
                {ev?.run_id} ({m.runtime_seconds}s)
              </span>
            </div>
            <div>
              <strong>GROUND TRUTH:</strong> {m.ground_truth}
            </div>
            <div>
              Includes legitimate look-alikes (kirana shops, payroll, rent splits, cash businesses) as hard negatives.
              External IBM AML evaluation: <code>python run_eval.py --ibm …</code>.
            </div>
          </div>

          {/* Stage 1: Detection */}
          <section className="space-y-3.5">
            <div className="flex items-center gap-2.5">
              <span className="h-7 w-7 rounded-full bg-black text-white font-mono text-xs font-bold flex items-center justify-center shrink-0">
                1
              </span>
              <div>
                <h2 className="font-display text-base font-bold uppercase leading-none">Detection</h2>
                <p className="font-mono text-[11px] mt-0.5">
                  Precision and coverage of monitoring rules plus Isolation Forest before investigation.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <StatCell title="Alerts evaluated" value={String(m.detection.alerts_evaluated)} />
              <StatCell
                title="Alert precision"
                value={pct(m.detection.alert_precision)}
                hint="Share of alerts whose subject is controlled by the criminal network"
              />
              <StatCell
                title="Criminal accounts alerted"
                value={pct(m.detection.controlled_account_coverage)}
                hint={`of ${m.detection.controlled_accounts} controlled accounts`}
                inverted
              />
            </div>
            <div className="overflow-x-auto brutal-card">
              <table className="w-full text-xs">
                <thead className="bg-black text-white font-mono uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="text-left py-3 px-5 font-bold">Pattern</th>
                    <th className="text-right py-3 px-4 font-bold">Alerts</th>
                    <th className="text-right py-3 px-4 font-bold">Truly suspicious</th>
                    <th className="text-right py-3 px-5 font-bold">Precision</th>
                  </tr>
                </thead>
                <tbody className="divide-y-2 divide-black">
                  {Object.entries(m.detection.by_alert_type).map(([k, v]) => (
                    <tr key={k} className="bg-white">
                      <td className="py-3 px-5 font-bold">{alertTypeLabel(k)}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{v.alerts}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{v.true_suspicious}</td>
                      <td className="py-3 px-5 text-right font-mono font-bold tabular-nums">{pct(v.precision)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Stage 2: Filing Decision */}
          <section className="space-y-3.5">
            <div className="flex items-center gap-2.5">
              <span className="h-7 w-7 rounded-full bg-black text-white font-mono text-xs font-bold flex items-center justify-center shrink-0">
                2
              </span>
              <div>
                <h2 className="font-display text-base font-bold uppercase leading-none">Filing decision</h2>
                <p className="font-mono text-[11px] mt-0.5">
                  Accuracy of filing an STR vs. closing with a written memo after full investigation.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
              <StatCell title="Precision" value={pct(m.filing.precision)} inverted hint="Filed STRs truly suspicious" />
              <StatCell title="Recall" value={pct(m.filing.recall)} inverted hint="Suspicious alerts filed" />
              <StatCell title="F1 score" value={m.filing.f1.toFixed(3)} />
              <StatCell
                title="Closed with memo"
                value={pct(m.filing.alert_reduction_rate)}
                hint="Alerts resolved without defensive filing"
              />
              <StatCell
                title="Look-alikes wrongly filed"
                value={pct(m.filing.hard_negative_false_file_rate)}
                hint={`of ${m.filing.hard_negative_cases} legitimate look-alike accounts`}
              />
              <StatCell
                title="Score-only ROC-AUC"
                value={m.filing.risk_score_roc_auc.toFixed(3)}
                hint="Weighted score is for tiering; evidence rules decide filing"
              />
              <StatCell title="Cases investigated" value={String(m.filing.cases_investigated)} />
              <StatCell title="Avg time per case" value={`${m.filing.avg_seconds_per_case.toFixed(2)}s`} />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-5 brutal-card p-5">
                <div className="font-mono text-xs font-bold uppercase tracking-wider mb-3.5 border-b-2 border-dashed border-black pb-2">
                  Filing confusion matrix
                </div>
                <div className="grid grid-cols-3 gap-2.5 text-xs text-center items-center font-mono">
                  <div />
                  <div className="font-bold uppercase">Filed STR</div>
                  <div className="font-bold uppercase">Closed</div>
                  <div className="text-left font-bold uppercase">Suspicious</div>
                  <div className="p-3.5 rounded-2xl border-2 border-black bg-black text-white font-bold tabular-nums">
                    {m.filing.confusion.true_positives}
                  </div>
                  <div className="p-3.5 rounded-2xl border-2 border-dashed border-black bg-white font-bold tabular-nums">
                    {m.filing.confusion.false_negatives}
                  </div>
                  <div className="text-left font-bold uppercase">Benign</div>
                  <div className="p-3.5 rounded-2xl border-2 border-dashed border-black bw-hatch font-bold tabular-nums">
                    <span className="bg-white px-2.5 py-0.5 rounded-full border border-black">
                      {m.filing.confusion.false_positives}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-2xl border-2 border-black bg-white font-bold tabular-nums">
                    {m.filing.confusion.true_negatives}
                  </div>
                </div>
              </div>

              <div className="lg:col-span-7 overflow-x-auto brutal-card">
                <table className="w-full text-xs">
                  <thead className="bg-black text-white font-mono uppercase tracking-wider text-[11px]">
                    <tr>
                      <th className="text-left py-3 px-5 font-bold">Pattern</th>
                      <th className="text-right py-3 px-3 font-bold">Cases</th>
                      <th className="text-right py-3 px-3 font-bold">Filed</th>
                      <th className="text-right py-3 px-3 font-bold">Suspicious</th>
                      <th className="text-right py-3 px-5 font-bold">Correct</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y-2 divide-black">
                    {Object.entries(m.filing.by_alert_type).map(([k, v]) => (
                      <tr key={k} className="bg-white">
                        <td className="py-3 px-5 font-bold">{alertTypeLabel(k)}</td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">{v.cases}</td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">{v.filed}</td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">{v.true_suspicious}</td>
                        <td className="py-3 px-5 text-right font-mono font-bold tabular-nums">
                          {pct(v.correct / Math.max(1, v.cases))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {/* Stage 3: Fact Checking */}
          <section className="space-y-3.5">
            <div className="flex items-center gap-2.5">
              <span className="h-7 w-7 rounded-full bg-black text-white font-mono text-xs font-bold flex items-center justify-center shrink-0">
                3
              </span>
              <div>
                <h2 className="font-display text-base font-bold uppercase leading-none">Fact checking</h2>
                <p className="font-mono text-[11px] mt-0.5">
                  Ledger grounding on genuine reports and catch rate on deliberately corrupted reports.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
              <StatCell title="Genuine reports verified" value={pct(m.fact_check.genuine_reports_ready)} inverted />
              <StatCell title="Claims grounded" value={pct(m.fact_check.mean_grounding_rate)} inverted />
              <StatCell title="5W1H completeness" value={pct(m.fact_check.mean_completeness_5w1h)} />
              <StatCell
                title="Corrupted reports caught"
                value={pct(m.fact_check.corruption_catch_rate)}
                hint={`${m.fact_check.corrupted_reports_tested} corrupted test cases`}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 md:grid-cols-5 gap-3">
              {Object.entries(m.fact_check.catch_rate_by_corruption).map(([k, v]) => (
                <div key={k} className="p-4 rounded-2xl border-2 border-black bg-white shadow-brutal-sm">
                  <div className="font-mono text-[10px] font-bold uppercase">{humanize(k)}</div>
                  <div className="text-lg font-bold font-mono tabular-nums mt-1">{pct(v)}</div>
                </div>
              ))}
            </div>
          </section>
        </>
      )}

      <section id="models" className="scroll-mt-24 space-y-3 pt-4">
        <div>
          <h2 className="text-xl font-bold">Models: risk scores and anomaly detection</h2>
          <p className="text-sm text-slate-600">The account risk engine and the Isolation Forest / LOF anomaly models that feed the AI agents.</p>
        </div>
        <RiskAnomalyPage />
      </section>
    </div>
  );
};
