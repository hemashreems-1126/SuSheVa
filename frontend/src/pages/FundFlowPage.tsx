import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Play, Download } from 'lucide-react';
import { apiClient } from '../api/client';
import { NetworkGraphView } from '../components/NetworkGraphView';
import { formatDateTime } from '../labels';

/** Modules B, C & E: Multi-Layer Fund Flow Reconstruction, Interactive Graph & Chronological Timeline. */
export const FundFlowPage: React.FC = () => {
  const [params] = useSearchParams();
  const [originTxn, setOriginTxn] = useState(params.get('txn') || '');
  const [accountId, setAccountId] = useState(params.get('account') || '');
  const [maxHops, setMaxHops] = useState(4);
  const [windowHours, setWindowHours] = useState(72);
  const [method, setMethod] = useState<'PROPORTIONAL' | 'FIFO'>('PROPORTIONAL');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<any | null>(null);
  const [timeline, setTimeline] = useState<any | null>(null);
  const [subTab, setSubTab] = useState<'graph' | 'paths' | 'timeline'>('graph');
  const [sampleTxns, setSampleTxns] = useState<any[]>([]);

  useEffect(() => {
    apiClient
      .getTransactions({ limit: 8 })
      .then((res) => {
        const list = res.transactions || [];
        setSampleTxns(list);
        if (!originTxn && !accountId && list.length > 0) {
          setOriginTxn(list[0].txn_id);
        }
      })
      .catch(() => {});
  }, []);

  const runTrace = useCallback(async () => {
    if (!originTxn.trim() && !accountId.trim()) {
      setError('Enter an Originating Transaction ID or Account ID.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await apiClient.reconstructFundFlow({
        origin_txn_id: originTxn.trim() || undefined,
        account_id: accountId.trim() || undefined,
        max_hops: maxHops,
        time_window_hours: windowHours,
        allocation_method: method,
      });
      setResult(data);
      const tl = await apiClient.getTimeline({
        account_id: data.origin_transaction?.receiver_account_id,
      });
      setTimeline(tl);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [originTxn, accountId, maxHops, windowHours, method]);

  useEffect(() => {
    if (params.get('txn') || params.get('account')) {
      runTrace();
    }
  }, [params]);

  const exportSnapshotJson = () => {
    if (!result) return;
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SUSHEVA_FUND_FLOW_${result.origin_transaction.txn_id}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b-2 border-dashed border-black">
        <div>
          <span className="inline-block font-mono text-[10px] font-bold uppercase tracking-widest px-3 py-0.5 rounded-full border-2 border-black bg-white mb-1.5">
            MODULES B, C &amp; E · EXACT DECIMAL RECONSTRUCTION
          </span>
          <h1 className="font-display text-2xl font-bold uppercase tracking-tight">
            Fund Flow Reconstruction
          </h1>
          <p className="font-mono text-xs mt-1">
            MULTI-HOP CONSERVATION · SPLIT &amp; CONSOLIDATION DETECTION · CHRONOLOGICAL TIMELINE
          </p>
        </div>
        {result && (
          <button
            type="button"
            onClick={exportSnapshotJson}
            className="px-4 py-2 bg-white text-black font-mono text-xs font-bold uppercase brutal-btn hover:bg-black hover:text-white inline-flex items-center gap-1.5 self-start sm:self-auto"
          >
            <Download className="h-3.5 w-3.5" />
            Export Snapshot (JSON)
          </button>
        )}
      </div>

      {/* Parameter Form */}
      <div className="brutal-card p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          <div>
            <label className="block font-mono text-[10px] font-bold uppercase mb-1 pl-2">Origin Txn ID</label>
            <input
              type="text"
              value={originTxn}
              onChange={(e) => setOriginTxn(e.target.value)}
              placeholder="TXN_..."
              className="w-full px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs"
            />
          </div>
          <div>
            <label className="block font-mono text-[10px] font-bold uppercase mb-1 pl-2">Or Seed Account</label>
            <input
              type="text"
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              placeholder="ACC_..."
              className="w-full px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs"
            />
          </div>
          <div>
            <label className="block font-mono text-[10px] font-bold uppercase mb-1 pl-2">Max Hops</label>
            <select
              value={maxHops}
              onChange={(e) => setMaxHops(Number(e.target.value))}
              className="w-full px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs font-bold"
            >
              {[1, 2, 3, 4, 5, 6].map((h) => (
                <option key={h} value={h}>
                  {h} hops
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-mono text-[10px] font-bold uppercase mb-1 pl-2">Time Window</label>
            <select
              value={windowHours}
              onChange={(e) => setWindowHours(Number(e.target.value))}
              className="w-full px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs font-bold"
            >
              <option value={6}>6 hours</option>
              <option value={24}>24 hours</option>
              <option value={72}>72 hours</option>
              <option value={168}>7 days</option>
            </select>
          </div>
          <div>
            <label className="block font-mono text-[10px] font-bold uppercase mb-1 pl-2">Allocation</label>
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as 'PROPORTIONAL' | 'FIFO')}
              className="w-full px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs font-bold"
            >
              <option value="PROPORTIONAL">PROPORTIONAL</option>
              <option value="FIFO">FIFO</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-[10px] font-bold uppercase">Quick pick:</span>
            {sampleTxns.slice(0, 4).map((t) => (
              <button
                key={t.txn_id}
                type="button"
                onClick={() => {
                  setOriginTxn(t.txn_id);
                  setAccountId('');
                }}
                className="px-2.5 py-0.5 rounded-full border border-black font-mono text-[10px] hover:bg-black hover:text-white"
              >
                {t.txn_id}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={runTrace}
            className="px-5 py-2 bg-black text-white font-mono text-xs font-bold uppercase brutal-btn hover:bg-white hover:text-black inline-flex items-center gap-1.5"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            {loading ? 'Reconstructing…' : 'Reconstruct Flow'}
          </button>
        </div>
      </div>

      {error && (
        <div className="px-5 py-3 rounded-full border-2 border-black bg-black text-white font-mono text-xs">
          <strong>[ERROR]</strong> {error}
        </div>
      )}

      {result && (
        <div className="space-y-5">
          {/* Conservation Summary */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="brutal-card p-4">
              <div className="font-mono text-[10px] font-bold uppercase">Originating Amount</div>
              <div className="font-mono text-2xl font-bold tabular-nums mt-1">
                ₹{Number(result.summary.original_amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </div>
              <div className="font-mono text-[10px] mt-1">{result.origin_transaction.txn_id}</div>
            </div>
            <div className="rounded-3xl border-2 border-black bg-black text-white shadow-brutal p-4">
              <div className="font-mono text-[10px] font-bold uppercase">Traced Downstream</div>
              <div className="font-mono text-2xl font-bold tabular-nums mt-1">
                ₹{Number(result.summary.traced_downstream_amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </div>
              <div className="font-mono text-[10px] mt-1">
                {result.summary.intermediary_count} INTERMEDIARIES · {result.summary.path_count} PATHS
              </div>
            </div>
            <div className="brutal-card p-4">
              <div className="font-mono text-[10px] font-bold uppercase">Untraced / Retained</div>
              <div className="font-mono text-2xl font-bold tabular-nums mt-1">
                ₹{Number(result.summary.untraced_or_retained_amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </div>
              <div className="font-mono text-[10px] mt-1">
                CONSERVATION: {result.summary.conservation_verified ? 'VERIFIED ✓' : 'CHECK'}
              </div>
            </div>
            <div className="brutal-card p-4">
              <div className="font-mono text-[10px] font-bold uppercase">Splits / Consolidations</div>
              <div className="font-mono text-2xl font-bold tabular-nums mt-1">
                {result.summary.split_events_count} / {result.summary.consolidation_events_count}
              </div>
              <div className="font-mono text-[10px] mt-1">
                MAX-FLOW BOUND: ₹{Number(result.summary.max_flow_upper_bound).toLocaleString('en-IN')}
              </div>
            </div>
          </div>

          {/* Epistemic Disclaimer */}
          <div className="px-5 py-3 rounded-2xl border-2 border-dashed border-black bg-white font-mono text-xs">
            <strong>[ATTRIBUTION &amp; UNCERTAINTY NOTICE]</strong> {result.methodology_disclaimer}
          </div>

          {/* Subtabs */}
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['graph', 'Interactive Flow Graph'],
                ['paths', `Reconstructed Paths (${result.paths.length})`],
                ['timeline', `Chronological Timeline (${timeline?.total_events ?? 0})`],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setSubTab(k)}
                className={`px-4 py-1.5 rounded-full border-2 border-black font-mono text-xs font-bold uppercase ${
                  subTab === k ? 'bg-black text-white' : 'bg-white text-black hover:bg-black hover:text-white'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          {subTab === 'graph' && (
            <div className="brutal-card p-5 space-y-4">
              <NetworkGraphView graphData={result.graph} />
              {(result.splits.length > 0 || result.consolidations.length > 0) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                  <div className="p-4 rounded-2xl border-2 border-black space-y-2">
                    <div className="font-mono text-xs font-bold uppercase">Split Events ({result.splits.length})</div>
                    {result.splits.length === 0 ? (
                      <div className="font-mono text-xs">None detected.</div>
                    ) : (
                      result.splits.map((s: any, i: number) => (
                        <div key={i} className="font-mono text-xs border-t border-dashed border-black pt-1.5">
                          <strong>{s.account_id}</strong> → {s.outbound_count} targets (₹{s.total_split_amount})
                        </div>
                      ))
                    )}
                  </div>
                  <div className="p-4 rounded-2xl border-2 border-black space-y-2">
                    <div className="font-mono text-xs font-bold uppercase">
                      Consolidation Events ({result.consolidations.length})
                    </div>
                    {result.consolidations.length === 0 ? (
                      <div className="font-mono text-xs">None detected.</div>
                    ) : (
                      result.consolidations.map((c: any, i: number) => (
                        <div key={i} className="font-mono text-xs border-t border-dashed border-black pt-1.5">
                          <strong>{c.account_id}</strong> ← {c.inbound_count} sources (₹{c.total_consolidated_amount})
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {subTab === 'paths' && (
            <div className="space-y-3">
              {result.paths.map((p: any, idx: number) => (
                <div key={idx} className="brutal-card p-5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold">{p.account_path.join(' → ')}</span>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-3 py-0.5 rounded-full border-2 border-black bg-black text-white font-mono text-xs font-bold">
                        ₹{p.amount_attributed}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full border border-black font-mono text-[10px] font-bold uppercase">
                        {p.attribution_method} · CONF: {p.confidence_level}
                      </span>
                      {p.is_uncertain && (
                        <span className="px-2.5 py-0.5 rounded-full border-2 border-dashed border-black font-mono text-[10px] font-bold uppercase">
                          UNCERTAIN LEAD
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="font-mono text-[11px]">TXNS: {p.related_txn_ids.join(', ')}</div>
                  {p.uncertainty_indicators?.length > 0 && (
                    <ul className="list-disc pl-5 text-xs space-y-0.5 pt-1 border-t border-dashed border-black">
                      {p.uncertainty_indicators.map((u: string, i: number) => (
                        <li key={i}>{u}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          )}

          {subTab === 'timeline' && (
            <div className="brutal-card overflow-hidden">
              <div className="px-5 py-3.5 bg-black text-white font-mono text-xs font-bold uppercase">
                Chronological Movement Timeline
              </div>
              {!timeline?.events?.length ? (
                <div className="p-8 text-center font-mono text-xs">NO TIMELINE EVENTS AVAILABLE.</div>
              ) : (
                <ul className="divide-y-2 divide-black">
                  {timeline.events.map((ev: any, idx: number) => (
                    <li key={idx} className="px-5 py-3.5 flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2.5 py-0.5 rounded-full border border-black font-mono text-[10px] font-bold uppercase">
                            {ev.category}
                          </span>
                          <span className="font-display text-sm font-bold">{ev.title}</span>
                        </div>
                        <p className="text-xs font-mono">{ev.description}</p>
                      </div>
                      <span className="font-mono text-[11px] tabular-nums">{formatDateTime(ev.timestamp)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
