import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { apiClient } from '../api/client';

/** Modules D & H: Circular Transaction Detection & Hidden Network Discovery. */
export const NetworkIntelligencePage: React.FC = () => {
  const [tab, setTab] = useState<'cycles' | 'hidden'>('cycles');
  const [accountFilter, setAccountFilter] = useState('');
  const [windowHours, setWindowHours] = useState(72);
  const [cyclesData, setCyclesData] = useState<any | null>(null);
  const [hiddenData, setHiddenData] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cyc, hid] = await Promise.all([
        apiClient.getCircularFlows({
          account_id: accountFilter.trim() || undefined,
          window_hours: windowHours,
          limit: 25,
        }),
        apiClient.getHiddenNetworks(3, 12),
      ]);
      setCyclesData(cyc);
      setHiddenData(hid);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [accountFilter, windowHours]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b-2 border-dashed border-black">
        <div>
          <span className="inline-block font-mono text-[10px] font-bold uppercase tracking-widest px-3 py-0.5 rounded-full border-2 border-black bg-white mb-1.5">
            MODULES D &amp; H · GRAPH INTELLIGENCE
          </span>
          <h1 className="font-display text-2xl font-bold uppercase tracking-tight">Network Intelligence</h1>
          <p className="font-mono text-xs mt-1">
            TIME-ORDERED CIRCULAR FLOWS · COMMUNITIES · COMMON INTERMEDIARIES &amp; HUBS
          </p>
        </div>
        <button
          type="button"
          onClick={loadAll}
          disabled={loading}
          className="px-4 py-2 bg-black text-white font-mono text-xs font-bold uppercase brutal-btn hover:bg-white hover:text-black inline-flex items-center gap-1.5 self-start sm:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Re-scan Network
        </button>
      </div>

      {error && (
        <div className="px-5 py-3 rounded-full border-2 border-black bg-black text-white font-mono text-xs">
          <strong>[ERROR]</strong> {error}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setTab('cycles')}
            className={`px-4 py-2 rounded-full border-2 border-black font-mono text-xs font-bold uppercase ${
              tab === 'cycles' ? 'bg-black text-white shadow-brutal-sm' : 'bg-white text-black'
            }`}
          >
            Circular Flows ({cyclesData?.total_cycles_detected ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setTab('hidden')}
            className={`px-4 py-2 rounded-full border-2 border-black font-mono text-xs font-bold uppercase ${
              tab === 'hidden' ? 'bg-black text-white shadow-brutal-sm' : 'bg-white text-black'
            }`}
          >
            Hidden Networks ({hiddenData?.common_intermediaries?.length ?? 0} bridges)
          </button>
        </div>

        {tab === 'cycles' && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={accountFilter}
              onChange={(e) => setAccountFilter(e.target.value)}
              placeholder="Filter account ID (optional)"
              className="px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs"
            />
            <select
              value={windowHours}
              onChange={(e) => setWindowHours(Number(e.target.value))}
              className="px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs font-bold"
            >
              <option value={24}>24h window</option>
              <option value={72}>72h window</option>
              <option value={168}>7d window</option>
            </select>
          </div>
        )}
      </div>

      {loading ? (
        <div className="p-10 text-center font-mono text-xs">ANALYZING TRANSACTION NETWORK…</div>
      ) : tab === 'cycles' ? (
        <div className="space-y-4">
          <div className="px-5 py-3 rounded-2xl border-2 border-dashed border-black bg-white font-mono text-xs">
            <strong>[ANALYTICAL NOTICE]</strong> {cyclesData?.analytical_notice}
          </div>

          {!cyclesData?.cycles?.length ? (
            <div className="brutal-card p-10 text-center font-mono text-xs">
              NO TIME-ORDERED CIRCULAR TRANSFERS DETECTED WITHIN {windowHours}H.
            </div>
          ) : (
            cyclesData.cycles.map((c: any) => (
              <div key={c.cycle_id} className="brutal-card p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-dashed border-black pb-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-3 py-0.5 rounded-full bg-black text-white font-mono text-xs font-bold">
                      {c.cycle_id}
                    </span>
                    <span className="font-mono text-xs font-bold">{c.accounts_involved.join(' → ')}</span>
                  </div>
                  <div className="flex flex-wrap gap-2 font-mono text-xs">
                    <span className="px-2.5 py-0.5 rounded-full border border-black font-bold">
                      TURNOVER: ₹{c.total_transaction_amount}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full border border-black">
                      DURATION: {c.duration_hours}h
                    </span>
                  </div>
                </div>
                <p className="text-xs leading-relaxed">{c.explanation}</p>
                <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
                  {c.transactions.map((t: any) => (
                    <span key={t.txn_id} className="px-2.5 py-0.5 rounded-full border border-black">
                      {t.txn_id} (₹{t.amount})
                    </span>
                  ))}
                </div>
                <p className="font-mono text-[11px] opacity-80">{c.caution_note}</p>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {/* Epistemic Legend */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {Object.entries(hiddenData?.classification_legend || {}).map(([k, v]) => (
              <div key={k} className="p-4 rounded-2xl border-2 border-black bg-white">
                <span
                  className={`inline-block px-2.5 py-0.5 rounded-full font-mono text-[10px] font-bold uppercase border border-black ${
                    k === 'DIRECTLY_OBSERVED' ? 'bg-black text-white' : 'bg-white text-black'
                  }`}
                >
                  {k}
                </span>
                <p className="font-mono text-[11px] mt-1.5">{String(v)}</p>
              </div>
            ))}
          </div>

          {/* Common Intermediaries */}
          <section className="brutal-card overflow-hidden">
            <div className="px-5 py-3.5 bg-black text-white font-mono text-xs font-bold uppercase">
              Common Intermediary Bridges ({hiddenData?.common_intermediaries?.length || 0})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b-2 border-black font-mono text-[11px] uppercase">
                    <th className="py-2.5 px-4 font-bold">Account</th>
                    <th className="py-2.5 px-4 font-bold">Senders → Receivers</th>
                    <th className="py-2.5 px-4 font-bold text-right">In / Out (INR)</th>
                    <th className="py-2.5 px-4 font-bold text-right">Pass-Through</th>
                    <th className="py-2.5 px-4 font-bold">Classification</th>
                  </tr>
                </thead>
                <tbody className="divide-y-2 divide-black">
                  {(hiddenData?.common_intermediaries || []).map((item: any) => (
                    <tr key={item.account_id}>
                      <td className="py-2.5 px-4">
                        <div className="font-bold">{item.label}</div>
                        <div className="font-mono text-[11px]">{item.account_id}</div>
                      </td>
                      <td className="py-2.5 px-4 font-mono">
                        {item.distinct_senders} → {item.distinct_receivers}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-right tabular-nums">
                        ₹{item.inbound_volume} / ₹{item.outbound_volume}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-right font-bold tabular-nums">
                        {(item.pass_through_ratio * 100).toFixed(0)}%
                      </td>
                      <td className="py-2.5 px-4">
                        <span className="px-2.5 py-0.5 rounded-full border border-dashed border-black font-mono text-[10px] font-bold uppercase">
                          {item.relationship_class}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Communities & Hubs */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <section className="brutal-card p-5 space-y-3">
              <h2 className="font-display text-sm font-bold uppercase border-b-2 border-dashed border-black pb-2">
                Algorithmic Communities ({hiddenData?.communities?.length || 0})
              </h2>
              {(hiddenData?.communities || []).map((c: any) => (
                <div key={c.community_id} className="p-3.5 rounded-2xl border-2 border-black space-y-1">
                  <div className="flex items-center justify-between font-mono text-xs font-bold">
                    <span>{c.community_id}</span>
                    <span>
                      {c.member_count} ACCOUNTS · ₹{c.internal_volume}
                    </span>
                  </div>
                  <div className="font-mono text-[10px]">{c.sample_members.join(', ')}</div>
                </div>
              ))}
            </section>

            <section className="brutal-card p-5 space-y-3">
              <h2 className="font-display text-sm font-bold uppercase border-b-2 border-dashed border-black pb-2">
                High-Connectivity Hubs
              </h2>
              {(hiddenData?.high_connectivity_hubs || []).slice(0, 8).map((h: any) => (
                <div
                  key={h.account_id}
                  className="px-4 py-2.5 rounded-full border-2 border-black flex items-center justify-between text-xs font-mono"
                >
                  <span className="font-bold truncate">
                    {h.account_id} · {h.label}
                  </span>
                  <span className="shrink-0">
                    IN:{h.in_degree} / OUT:{h.out_degree} · BTW:{h.betweenness_centrality}
                  </span>
                </div>
              ))}
            </section>
          </div>
        </div>
      )}
    </div>
  );
};
