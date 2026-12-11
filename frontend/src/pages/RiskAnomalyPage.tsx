import React, { useCallback, useEffect, useState } from 'react';
import { Play, Search } from 'lucide-react';
import { apiClient } from '../api/client';
import { RiskBadge } from '../components/RiskBadge';

/** Modules F & G: Dynamic Explainable Account Risk Scoring & Multi-Model AI Anomaly Detection. */
export const RiskAnomalyPage: React.FC = () => {
  const [tab, setTab] = useState<'risk' | 'anomalies'>('risk');
  const [leaderboard, setLeaderboard] = useState<any[]>([]);
  const [selectedRisk, setSelectedRisk] = useState<any | null>(null);
  const [lookupAcc, setLookupAcc] = useState('');

  // Anomaly scan state
  const [contamination, setContamination] = useState(0.05);
  const [zThreshold, setZThreshold] = useState(2.5);
  const [anomalies, setAnomalies] = useState<any | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadRisk = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getRiskLeaderboard(25);
      setLeaderboard(res.leaderboard || []);
      if (res.leaderboard?.length && !selectedRisk) {
        setSelectedRisk(res.leaderboard[0]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  const runAnomalyScan = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setAnomalies(await apiClient.scanAnomalies({ contamination, z_threshold: zThreshold, limit: 35 }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [contamination, zThreshold]);

  useEffect(() => {
    loadRisk();
  }, [loadRisk]);

  useEffect(() => {
    if (tab === 'anomalies' && !anomalies) runAnomalyScan();
  }, [tab, anomalies, runAnomalyScan]);

  const inspectAccount = async () => {
    if (!lookupAcc.trim()) return;
    setError(null);
    try {
      setSelectedRisk(await apiClient.getAccountRisk(lookupAcc.trim()));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-5">
      <div className="pb-4 border-b-2 border-dashed border-black">
        <span className="inline-block font-mono text-[10px] font-bold uppercase tracking-widest px-3 py-0.5 rounded-full border-2 border-black bg-white mb-1.5">
          MODULES F &amp; G · EXPLAINABLE SCORING &amp; ML
        </span>
        <h1 className="font-display text-2xl font-bold uppercase tracking-tight">Risk &amp; Anomaly Detection</h1>
        <p className="font-mono text-xs mt-1">
          NON-PROTECTED BEHAVIORAL RISK SCORING · ISOLATION FOREST + LOF + Z-SCORE + GRAPH OUTLIERS
        </p>
      </div>

      {error && (
        <div className="px-5 py-3 rounded-full border-2 border-black bg-black text-white font-mono text-xs">
          <strong>[ERROR]</strong> {error}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setTab('risk')}
          className={`px-4 py-2 rounded-full border-2 border-black font-mono text-xs font-bold uppercase ${
            tab === 'risk' ? 'bg-black text-white shadow-brutal-sm' : 'bg-white text-black'
          }`}
        >
          Dynamic Account Risk ({leaderboard.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('anomalies')}
          className={`px-4 py-2 rounded-full border-2 border-black font-mono text-xs font-bold uppercase ${
            tab === 'anomalies' ? 'bg-black text-white shadow-brutal-sm' : 'bg-white text-black'
          }`}
        >
          Multi-Model Anomaly Scan ({anomalies?.total_anomalies ?? '—'})
        </button>
      </div>

      {tab === 'risk' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Leaderboard */}
          <div className="lg:col-span-5 space-y-3">
            <div className="flex gap-2">
              <div className="flex-1 relative">
                <Search className="h-4 w-4 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={lookupAcc}
                  onChange={(e) => setLookupAcc(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && inspectAccount()}
                  placeholder="Score any account ID…"
                  className="w-full pl-9 pr-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs"
                />
              </div>
              <button
                type="button"
                onClick={inspectAccount}
                className="px-4 py-2 bg-black text-white font-mono text-xs font-bold uppercase brutal-btn hover:bg-white hover:text-black"
              >
                Score
              </button>
            </div>

            <div className="brutal-card overflow-hidden">
              <div className="px-4 py-3 bg-black text-white font-mono text-xs font-bold uppercase">
                Account Risk Leaderboard
              </div>
              {loading ? (
                <div className="p-8 text-center font-mono text-xs">COMPUTING SCORES…</div>
              ) : (
                <ul className="divide-y-2 divide-black max-h-[540px] overflow-y-auto">
                  {leaderboard.map((item) => {
                    const active = selectedRisk?.account_id === item.account_id;
                    return (
                      <li key={item.account_id}>
                        <button
                          type="button"
                          onClick={() => setSelectedRisk(item)}
                          className={`w-full text-left px-4 py-3 flex items-center justify-between gap-2 transition-colors ${
                            active ? 'bg-black text-white' : 'bg-white text-black hover:bg-black/5'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="font-display text-xs font-bold truncate">{item.holder_name}</div>
                            <div className="font-mono text-[10px] opacity-80">{item.account_id}</div>
                          </div>
                          <span
                            className={`font-mono text-xs font-bold px-2.5 py-0.5 rounded-full border ${
                              active ? 'border-white bg-white text-black' : 'border-black'
                            }`}
                          >
                            {item.risk_score} · {item.risk_category}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          {/* Right Explainability Panel */}
          <div className="lg:col-span-7">
            {selectedRisk ? (
              <div className="brutal-card p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-dashed border-black pb-3">
                  <div>
                    <h2 className="font-display text-lg font-bold uppercase">{selectedRisk.holder_name}</h2>
                    <div className="font-mono text-xs">{selectedRisk.account_id}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <RiskBadge band={selectedRisk.risk_category} score={selectedRisk.risk_score} size="lg" />
                    <span className="px-3 py-1 rounded-full border-2 border-black font-mono text-[11px] font-bold">
                      CONF: {selectedRisk.confidence} ({Math.round(selectedRisk.data_completeness * 100)}%)
                    </span>
                  </div>
                </div>

                <p className="text-sm font-medium">{selectedRisk.explanation}</p>

                <div className="space-y-2.5">
                  {selectedRisk.indicators.map((ind: any) => (
                    <div key={ind.code} className="p-3.5 rounded-2xl border-2 border-black space-y-1">
                      <div className="flex items-center justify-between gap-2 font-mono text-xs">
                        <span className="font-bold uppercase">
                          {ind.triggered ? '● ' : '○ '}
                          {ind.name}
                        </span>
                        <span className="font-bold tabular-nums">
                          {ind.points} / {ind.max_points} pts
                        </span>
                      </div>
                      <p className="text-xs">{ind.detail}</p>
                      {ind.supporting_txn_ids?.length > 0 && (
                        <div className="font-mono text-[10px] opacity-80">
                          TXNS: {ind.supporting_txn_ids.join(', ')}
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <div className="px-4 py-2.5 rounded-2xl border-2 border-dashed border-black font-mono text-[11px]">
                  <strong>[GOVERNANCE]</strong> {selectedRisk.governance_notice}
                </div>
              </div>
            ) : (
              <div className="brutal-card p-10 text-center font-mono text-xs">
                SELECT AN ACCOUNT TO INSPECT ITS EXPLAINABLE RISK BREAKDOWN.
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="brutal-card p-5 flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-wrap gap-4">
              <div>
                <label className="block font-mono text-[10px] font-bold uppercase mb-1 pl-2">
                  Contamination ({Math.round(contamination * 100)}%)
                </label>
                <input
                  type="range"
                  min="0.01"
                  max="0.15"
                  step="0.01"
                  value={contamination}
                  onChange={(e) => setContamination(Number(e.target.value))}
                  className="accent-black"
                />
              </div>
              <div>
                <label className="block font-mono text-[10px] font-bold uppercase mb-1 pl-2">
                  Z-Score Threshold ({zThreshold})
                </label>
                <input
                  type="range"
                  min="1.5"
                  max="4.5"
                  step="0.1"
                  value={zThreshold}
                  onChange={(e) => setZThreshold(Number(e.target.value))}
                  className="accent-black"
                />
              </div>
            </div>
            <button
              type="button"
              onClick={runAnomalyScan}
              disabled={loading}
              className="px-5 py-2 bg-black text-white font-mono text-xs font-bold uppercase brutal-btn hover:bg-white hover:text-black inline-flex items-center gap-1.5"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              {loading ? 'Scanning…' : 'Run Multi-Model Scan'}
            </button>
          </div>

          {anomalies && (
            <>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {Object.entries(anomalies.summary_by_technique || {}).map(([k, v]) => (
                  <div key={k} className="brutal-card p-4">
                    <div className="font-mono text-[10px] font-bold uppercase">{k.replace(/_/g, ' ')}</div>
                    <div className="font-mono text-2xl font-bold tabular-nums mt-1">{String(v)}</div>
                  </div>
                ))}
              </div>

              <div className="px-5 py-2.5 rounded-2xl border-2 border-dashed border-black bg-white font-mono text-xs">
                {anomalies.evaluation_note}
              </div>

              <div className="brutal-card overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="border-b-2 border-black bg-black text-white font-mono uppercase text-[11px]">
                        <th className="py-3 px-4 font-bold">Account</th>
                        <th className="py-3 px-4 font-bold">Models Triggered</th>
                        <th className="py-3 px-4 font-bold text-right">Volume (INR)</th>
                        <th className="py-3 px-4 font-bold">Explanation</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y-2 divide-black">
                      {(anomalies.anomalies || []).map((a: any) => (
                        <tr key={a.account_id} className="bg-white">
                          <td className="py-3 px-4 whitespace-nowrap">
                            <div className="font-mono font-bold">{a.account_id}</div>
                            <RiskBadge band={a.severity} size="sm" />
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex flex-wrap gap-1">
                              {a.techniques.map((t: string) => (
                                <span
                                  key={t}
                                  className="px-2 py-0.5 rounded-full border border-black font-mono text-[10px] font-bold"
                                >
                                  {t}
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="py-3 px-4 font-mono font-bold tabular-nums text-right whitespace-nowrap">
                            ₹{a.total_volume}
                          </td>
                          <td className="py-3 px-4 text-xs leading-snug max-w-md">{a.explanation}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
