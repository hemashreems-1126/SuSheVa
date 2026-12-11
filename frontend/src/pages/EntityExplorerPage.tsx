import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, Search, UserRound, Network, Activity } from 'lucide-react';
import { apiClient, isOffline } from '../api/client';
import { EntityProfile } from '../types';
import { NetworkGraphView } from '../components/NetworkGraphView';
import { alertTypeLabel, formatDateTime } from '../labels';

const money = (amount: number, currency: string) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: currency || 'INR', maximumFractionDigits: 0 }).format(amount);

export const EntityExplorerPage: React.FC<{ initialId?: string; embedded?: boolean }> = ({ initialId, embedded = false }) => {
  const params = useParams();
  const entityId = params.entityId ?? initialId;
  const [term, setTerm] = useState('');
  const [entity, setEntity] = useState<EntityProfile | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [searched, setSearched] = useState(false);

  useEffect(() => {
    if (!entityId) return;
    setTerm(entityId); setLoading(true); setError(''); setSearched(true); setEntity(null);
    apiClient.getEntity(entityId).then(setEntity).catch((err) => setError(err instanceof Error ? err.message : String(err))).finally(() => setLoading(false));
  }, [entityId]);

  const search = async (value = term) => {
    const id = value.trim();
    if (!id) return;
    setTerm(id); setLoading(true); setError(''); setSearched(true); setEntity(null);
    try { setEntity(await apiClient.getEntity(id)); }
    catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setLoading(false); }
  };

  return <div className="space-y-5">
    {!embedded && <header className="pb-4 border-b-2 border-dashed border-black">
      <span className="inline-block font-mono text-[10px] font-bold uppercase tracking-widest px-3 py-0.5 rounded-full border-2 border-black mb-1.5">SUSHEVA BANK · LEDGER INVESTIGATION</span>
      <h1 className="font-display text-2xl font-bold uppercase">Entity Explorer</h1>
      <p className="font-mono text-xs mt-1">Search a customer ID or account ID to inspect its ledger context, alerts, cases, and network.</p>
    </header>}
    <form onSubmit={(e) => { e.preventDefault(); void search(); }} className="flex flex-col sm:flex-row gap-2">
      <div className="relative flex-1"><Search className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4"/><input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="e.g. CUST_0220 or ACC_CUST_0220_1" className="w-full pl-11 pr-4 py-3 rounded-full border-2 border-black font-mono text-sm focus:outline-none focus:shadow-brutal-sm"/></div>
      <button disabled={!term.trim() || loading} className="px-6 py-3 rounded-full border-2 border-black bg-black text-white font-mono text-xs font-bold uppercase disabled:opacity-40">{loading ? 'Searching…' : 'Explore entity'}</button>
    </form>
    {isOffline() && <div className="rounded-2xl border-2 border-black bg-black p-4 text-white font-mono text-xs">OFFLINE SNAPSHOT: this snapshot does not include customer and transaction ledger records. Entity Explorer needs a live backend connection.</div>}
    {error && <div className="rounded-2xl border-2 border-black p-4 font-mono text-xs"><strong>LOOKUP FAILED</strong><p className="mt-1">{error}</p></div>}
    {searched && !loading && !entity && !error && <div className="rounded-2xl border-2 border-dashed border-black p-8 text-center font-mono text-xs">No entity data was returned for this identifier.</div>}
    {entity && <div className="space-y-5">
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="brutal-card p-4"><div className="font-mono text-[10px] uppercase">Customer</div><div className="mt-1 font-bold">{entity.customer?.full_name || 'Account only'}</div><div className="font-mono text-[10px]">{entity.customer?.customer_id || 'No customer profile'}</div></div>
        <div className="brutal-card p-4"><div className="font-mono text-[10px] uppercase">Accounts</div><div className="mt-1 text-2xl font-bold font-mono">{entity.accounts.length}</div><div className="font-mono text-[10px]">associated accounts</div></div>
        <div className="brutal-card p-4"><div className="font-mono text-[10px] uppercase">Transactions</div><div className="mt-1 text-2xl font-bold font-mono">{entity.transaction_count.toLocaleString('en-IN')}</div><div className="font-mono text-[10px]">{entity.transactions_truncated ? 'Latest 100 shown' : 'ledger records'}</div></div>
        <div className="brutal-card p-4"><div className="font-mono text-[10px] uppercase">Risk connections</div><div className="mt-1 text-2xl font-bold font-mono">{entity.network.high_risk_connections_count ?? '—'}</div><div className="font-mono text-[10px]">within two hops</div></div>
      </section>
      {entity.customer && <section className="brutal-card p-5"><h2 className="flex items-center gap-2 font-display font-bold uppercase"><UserRound className="h-4 w-4"/> Customer profile</h2><div className="mt-3 grid grid-cols-2 md:grid-cols-4 gap-3 text-xs"><div><b>Risk tier</b><div>{entity.customer.risk_tier}</div></div><div><b>KYC</b><div>{entity.customer.kyc_status}</div></div><div><b>Occupation</b><div>{entity.customer.occupation}</div></div><div><b>Country</b><div>{entity.customer.country}</div></div><div><b>PEP</b><div>{entity.customer.is_pep ? 'Yes' : 'No'}</div></div><div><b>Sanctioned</b><div>{entity.customer.is_sanctioned ? 'Yes' : 'No'}</div></div></div></section>}
      <section className="brutal-card overflow-hidden"><div className="px-5 py-3 bg-black text-white font-mono text-xs font-bold uppercase">Accounts</div><div className="divide-y-2 divide-black">{entity.accounts.map((a) => <div key={a.account_id} className="p-4 flex flex-wrap justify-between gap-2 text-xs"><span><b className="font-mono">{a.account_id}</b><span className="ml-2">{a.account_type} · {a.status}</span></span><b>{money(a.balance, a.currency)}</b></div>)}</div></section>
      <section className="brutal-card p-5 space-y-3"><h2 className="flex items-center gap-2 font-display font-bold uppercase"><Network className="h-4 w-4"/> Transaction network</h2><p className="font-mono text-[11px]">{entity.network.total_counterparties ?? 0} counterparties · shortest watchlist path: {entity.network.shortest_path_to_watchlist || 'none identified'}</p><NetworkGraphView graphData={entity.network}/></section>
      <div className="grid lg:grid-cols-2 gap-5">
        <section className="brutal-card overflow-hidden"><div className="px-5 py-3 bg-black text-white font-mono text-xs font-bold uppercase">Related alerts ({entity.alerts.length})</div><div className="divide-y-2 divide-black max-h-96 overflow-y-auto">{entity.alerts.length ? entity.alerts.map((a) => <Link key={a.alert_id} to="/alerts" className="block p-4 hover:bg-slate-50"><div className="flex justify-between gap-2 text-xs font-bold"><span>{alertTypeLabel(a.alert_type)} · {a.alert_id}</span><span>{a.severity}</span></div><p className="mt-1 text-xs line-clamp-2">{a.trigger_reason}</p></Link>) : <p className="p-4 text-xs">No related alerts.</p>}</div></section>
        <section className="brutal-card overflow-hidden"><div className="px-5 py-3 bg-black text-white font-mono text-xs font-bold uppercase">Investigations ({entity.cases.length})</div><div className="divide-y-2 divide-black max-h-96 overflow-y-auto">{entity.cases.length ? entity.cases.map((c) => <Link key={c.case_id} to={`/cases/${c.case_id}`} className="p-4 flex items-center justify-between gap-2 hover:bg-slate-50"><span><b className="font-mono text-xs">{c.case_id}</b><span className="block text-[11px]">{c.alert_id} · {c.risk_band} risk · {c.decision}</span></span><ArrowRight className="h-4 w-4"/></Link>) : <p className="p-4 text-xs">No related investigations.</p>}</div></section>
      </div>
      <section className="brutal-card overflow-hidden"><div className="px-5 py-3 bg-black text-white font-mono text-xs font-bold uppercase flex gap-2 items-center"><Activity className="h-4 w-4"/> Recent transactions{entity.transactions_truncated ? ' · latest 100' : ''}</div><div className="overflow-x-auto"><table className="w-full text-xs"><thead><tr className="font-mono uppercase text-left border-b-2 border-black"><th className="p-3">Transaction</th><th className="p-3">Flow</th><th className="p-3">Amount</th><th className="p-3">Channel</th><th className="p-3">Time</th></tr></thead><tbody className="divide-y-2 divide-black">{entity.transactions.map((t) => <tr key={t.txn_id}><td className="p-3 font-mono">{t.txn_id}</td><td className="p-3 font-mono">{t.sender_account_id} → {t.receiver_account_id}</td><td className="p-3 font-bold">{money(t.amount,t.currency)}</td><td className="p-3">{t.channel} · {t.txn_type}</td><td className="p-3 whitespace-nowrap">{t.timestamp ? formatDateTime(t.timestamp) : '—'}</td></tr>)}</tbody></table></div></section>
    </div>}
  </div>;
};
