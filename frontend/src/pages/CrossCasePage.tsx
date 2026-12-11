import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, RefreshCw } from 'lucide-react';
import { apiClient } from '../api/client';

/** Module I: Cross-Case Account Intelligence (strictly scoped to authorized cases). */
export const CrossCasePage: React.FC = () => {
  const [query, setQuery] = useState('');
  const [minShared, setMinShared] = useState(1);
  const [data, setData] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(
        await apiClient.getCrossCase({
          account_query: query.trim() || undefined,
          min_shared_cases: minShared,
        }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [query, minShared]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b-2 border-dashed border-black">
        <div>
          <span className="inline-block font-mono text-[10px] font-bold uppercase tracking-widest px-3 py-0.5 rounded-full border-2 border-black bg-white mb-1.5">
            MODULE I · MULTI-INVESTIGATION INTELLIGENCE
          </span>
          <h1 className="font-display text-2xl font-bold uppercase tracking-tight">Cross-Case Intelligence</h1>
          <p className="font-mono text-xs mt-1">
            RECURRING INTERMEDIARIES · OVERLAPPING NETWORKS · SHARED PAYMENT REFERENCES
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="px-4 py-2 bg-black text-white font-mono text-xs font-bold uppercase brutal-btn hover:bg-white hover:text-black inline-flex items-center gap-1.5 self-start sm:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="px-5 py-3 rounded-full border-2 border-black bg-black text-white font-mono text-xs">
          <strong>[ERROR]</strong> {error}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2.5">
        <div className="flex-1 min-w-[240px] relative">
          <Search className="h-4 w-4 absolute left-4 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search account ID across authorized cases…"
            className="w-full pl-10 pr-4 py-2.5 rounded-full border-2 border-black bg-white font-mono text-xs"
          />
        </div>
        <select
          value={minShared}
          onChange={(e) => setMinShared(Number(e.target.value))}
          className="px-4 py-2.5 rounded-full border-2 border-black bg-white font-mono text-xs font-bold uppercase"
        >
          <option value={1}>1+ authorized cases</option>
          <option value={2}>2+ shared cases only</option>
        </select>
      </div>

      {data && (
        <>
          <div className="px-5 py-3 rounded-2xl border-2 border-dashed border-black bg-white font-mono text-xs flex flex-wrap items-center justify-between gap-2">
            <span>{data.access_policy_note}</span>
            <span className="font-bold">
              SCANNED: {data.authorized_cases_scanned} · EXCLUDED: {data.restricted_cases_excluded}
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <section className="lg:col-span-7 brutal-card overflow-hidden">
              <div className="px-5 py-3.5 bg-black text-white font-mono text-xs font-bold uppercase">
                Accounts Across Authorized Cases ({data.recurring_accounts?.length || 0})
              </div>
              {!data.recurring_accounts?.length ? (
                <div className="p-8 text-center font-mono text-xs">NO MATCHING CROSS-CASE ACCOUNTS FOUND.</div>
              ) : (
                <ul className="divide-y-2 divide-black">
                  {data.recurring_accounts.map((item: any) => (
                    <li key={item.account_id} className="p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <Link to={`/entities/${item.account_id}`} className="font-mono text-sm font-bold underline">
                          {item.account_id}
                        </Link>
                        <span className="px-3 py-0.5 rounded-full bg-black text-white font-mono text-[11px] font-bold">
                          {item.case_count} CASE(S)
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {item.cases.map((c: any) => (
                          <Link
                            key={c.case_id}
                            to={`/investigations/${c.case_id}`}
                            className="px-3 py-0.5 rounded-full border-2 border-black font-mono text-[10px] font-bold hover:bg-black hover:text-white"
                          >
                            {c.case_id} ({c.risk_band})
                          </Link>
                        ))}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="lg:col-span-5 space-y-5">
              <div className="brutal-card p-5 space-y-3">
                <h2 className="font-display text-sm font-bold uppercase border-b-2 border-dashed border-black pb-2">
                  Overlapping Case Networks ({data.overlapping_networks?.length || 0})
                </h2>
                {!data.overlapping_networks?.length ? (
                  <p className="font-mono text-xs">No overlapping authorized case pairs yet.</p>
                ) : (
                  data.overlapping_networks.map((ov: any, idx: number) => (
                    <div key={idx} className="p-3 rounded-2xl border-2 border-black font-mono text-xs space-y-1">
                      <div className="font-bold">
                        {ov.case_a} ⇄ {ov.case_b} ({ov.shared_account_count} shared)
                      </div>
                      <div className="text-[10px]">{ov.shared_accounts.join(', ')}</div>
                    </div>
                  ))
                )}
              </div>

              <div className="brutal-card p-5 space-y-3">
                <h2 className="font-display text-sm font-bold uppercase border-b-2 border-dashed border-black pb-2">
                  Shared Payment References ({data.shared_payment_references?.length || 0})
                </h2>
                {!data.shared_payment_references?.length ? (
                  <p className="font-mono text-xs">No shared UTR/payment references observed across authorized accounts.</p>
                ) : (
                  data.shared_payment_references.map((ref: any) => (
                    <div key={ref.payment_reference} className="p-3 rounded-2xl border-2 border-black font-mono text-xs space-y-1">
                      <div className="font-bold">
                        {ref.payment_reference} ({ref.transaction_count} txns)
                      </div>
                      <div className="text-[10px]">{ref.txn_ids.join(', ')}</div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
};
