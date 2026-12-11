import React, { useCallback, useEffect, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { Plus } from 'lucide-react';
import { apiClient } from '../api/client';
import { InvestigationCaseSummary } from '../types';

/** Module N: Fund Recovery Monitoring (Distinct Lifecycle Stages — Traced Never Conflated with Recovered). */
export const FundRecoveryPage: React.FC = () => {
  const [portfolio, setPortfolio] = useState<any | null>(null);
  const [cases, setCases] = useState<InvestigationCaseSummary[]>([]);
  const [caseId, setCaseId] = useState('');
  const [institution, setInstitution] = useState('Susheva Bank');
  const [accountId, setAccountId] = useState('');
  const [reported, setReported] = useState('');
  const [traced, setTraced] = useState('');
  const [frozen, setFrozen] = useState('0.00');
  const [recovered, setRecovered] = useState('0.00');
  const [status, setStatus] = useState('TRACED');
  const [bankRef, setBankRef] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [p, c] = await Promise.all([
        apiClient.getRecoveryPortfolio(),
        apiClient.getInvestigations({ limit: 100 }),
      ]);
      setPortfolio(p);
      setCases(c);
      if (c.length > 0 && !caseId) setCaseId(c[0].case_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!caseId || !reported) return;
    setBusy(true);
    setError(null);
    try {
      await apiClient.createRecoveryRecord(caseId, {
        account_id: accountId || undefined,
        institution_name: institution,
        reported_amount: reported,
        identified_amount: traced || reported,
        traced_amount: traced || '0.00',
        notified_amount: frozen !== '0.00' ? frozen : '0.00',
        bank_action_amount: frozen !== '0.00' ? frozen : '0.00',
        frozen_amount: frozen || '0.00',
        recovered_amount: recovered || '0.00',
        status,
        bank_reference: bankRef || undefined,
        notes: notes || undefined,
      });
      setReported('');
      setTraced('');
      setFrozen('0.00');
      setRecovered('0.00');
      setBankRef('');
      setNotes('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const totals = portfolio?.totals || {};
  const chartData = [
    { stage: 'Reported', amount: Number(totals.reported_amount || 0) },
    { stage: 'Traced', amount: Number(totals.traced_amount || 0) },
    { stage: 'Bank Action', amount: Number(totals.bank_action_amount || 0) },
    { stage: 'Frozen / Lien', amount: Number(totals.frozen_amount || 0) },
    { stage: 'Recovered', amount: Number(totals.recovered_amount || 0) },
    { stage: 'Untraced', amount: Number(totals.untraced_amount || 0) },
  ];

  return (
    <div className="space-y-5">
      <div className="pb-4 border-b-2 border-dashed border-black">
        <span className="inline-block font-mono text-[10px] font-bold uppercase tracking-widest px-3 py-0.5 rounded-full border-2 border-black bg-white mb-1.5">
          MODULE N · EXACT DECIMAL RECOVERY LEDGER
        </span>
        <h1 className="font-display text-2xl font-bold uppercase tracking-tight">Fund Recovery Monitoring</h1>
        <p className="font-mono text-xs mt-1">
          REPORTED ≠ TRACED ≠ FROZEN ≠ RECOVERED · DISTINCT VERIFIED STAGE ACCOUNTING
        </p>
      </div>

      {error && (
        <div className="px-5 py-3 rounded-full border-2 border-black bg-black text-white font-mono text-xs">
          <strong>[ERROR]</strong> {error}
        </div>
      )}

      {/* Distinct Stage KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="brutal-card p-5">
          <div className="font-mono text-[10px] font-bold uppercase">Reported Fraud</div>
          <div className="font-mono text-2xl font-bold tabular-nums mt-1">
            ₹{Number(totals.reported_amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
        </div>
        <div className="brutal-card p-5">
          <div className="font-mono text-[10px] font-bold uppercase">Traced (Lead Only)</div>
          <div className="font-mono text-2xl font-bold tabular-nums mt-1">
            ₹{Number(totals.traced_amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
        </div>
        <div className="brutal-card p-5">
          <div className="font-mono text-[10px] font-bold uppercase">Frozen / Lien-Marked</div>
          <div className="font-mono text-2xl font-bold tabular-nums mt-1">
            ₹{Number(totals.frozen_amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
        </div>
        <div className="rounded-3xl border-2 border-black bg-black text-white shadow-brutal p-5">
          <div className="font-mono text-[10px] font-bold uppercase">Actually Recovered</div>
          <div className="font-mono text-2xl font-bold tabular-nums mt-1">
            ₹{Number(totals.recovered_amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
        </div>
      </div>

      {/* Recovery Stage Chart + Create Form */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-6 brutal-card p-5 space-y-3">
          <div className="border-b-2 border-dashed border-black pb-2">
            <h2 className="font-display text-sm font-bold uppercase">Recovery Pipeline Comparison (INR)</h2>
            <p className="font-mono text-[11px]">{portfolio?.governance_notice}</p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 10, right: 16, left: 0, bottom: 8 }}>
                <XAxis dataKey="stage" stroke="#000000" fontSize={10} tickLine={false} />
                <YAxis stroke="#000000" fontSize={10} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    border: '2px solid #000000',
                    borderRadius: '16px',
                    fontFamily: 'IBM Plex Mono, monospace',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="amount" radius={[999, 999, 0, 0]} barSize={28}>
                  {chartData.map((d) => (
                    <Cell key={d.stage} fill="#000000" />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <form onSubmit={handleCreate} className="lg:col-span-6 brutal-card p-5 space-y-3">
          <h2 className="font-display text-sm font-bold uppercase border-b-2 border-dashed border-black pb-2">
            Log Recovery / Lien Record
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <select
              value={caseId}
              onChange={(e) => setCaseId(e.target.value)}
              className="px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs font-bold"
              required
            >
              <option value="">Select Case *</option>
              {cases.map((c) => (
                <option key={c.case_id} value={c.case_id}>
                  {c.case_id} · {c.subject_name || c.title || 'Case'}
                </option>
              ))}
            </select>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs font-bold"
            >
              <option value="REPORTED">REPORTED</option>
              <option value="TRACED">TRACED</option>
              <option value="INSTITUTION_NOTIFIED">INSTITUTION NOTIFIED</option>
              <option value="BANK_ACTION_CONFIRMED">BANK ACTION CONFIRMED</option>
              <option value="FROZEN_LIEN_MARKED">FROZEN / LIEN-MARKED</option>
              <option value="PARTIALLY_RECOVERED">PARTIALLY RECOVERED</option>
              <option value="RECOVERED">RECOVERED</option>
            </select>
            <input
              type="text"
              value={institution}
              onChange={(e) => setInstitution(e.target.value)}
              placeholder="Receiving Institution"
              className="px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs"
            />
            <input
              type="text"
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              placeholder="Target Account ID"
              className="px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs"
            />
            <input
              type="text"
              value={reported}
              onChange={(e) => setReported(e.target.value)}
              placeholder="Reported ₹ (e.g. 150000.00) *"
              className="px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs"
              required
            />
            <input
              type="text"
              value={traced}
              onChange={(e) => setTraced(e.target.value)}
              placeholder="Traced ₹"
              className="px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs"
            />
            <input
              type="text"
              value={frozen}
              onChange={(e) => setFrozen(e.target.value)}
              placeholder="Frozen / Lien ₹"
              className="px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs"
            />
            <input
              type="text"
              value={recovered}
              onChange={(e) => setRecovered(e.target.value)}
              placeholder="Actually Recovered ₹"
              className="px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              value={bankRef}
              onChange={(e) => setBankRef(e.target.value)}
              placeholder="Bank Lien / NCRP Ref"
              className="px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs"
            />
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Verification note"
              className="px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs"
            />
          </div>
          <button
            type="submit"
            disabled={busy || !caseId || !reported}
            className="px-5 py-2 bg-black text-white font-mono text-xs font-bold uppercase brutal-btn hover:bg-white hover:text-black disabled:opacity-40 inline-flex items-center gap-1.5"
          >
            <Plus className="h-3.5 w-3.5" />
            {busy ? 'Recording…' : 'Add Recovery Record'}
          </button>
        </form>
      </div>

      {/* Records Table */}
      <div className="brutal-card overflow-hidden">
        <div className="px-5 py-3.5 bg-black text-white font-mono text-xs font-bold uppercase">
          Recovery Ledger ({portfolio?.records?.length || 0})
        </div>
        {!portfolio?.records?.length ? (
          <div className="p-8 text-center font-mono text-xs">NO RECOVERY RECORDS TRACKED YET.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b-2 border-black font-mono uppercase text-[11px]">
                  <th className="py-3 px-4 font-bold">Case / Account</th>
                  <th className="py-3 px-4 font-bold">Status</th>
                  <th className="py-3 px-4 font-bold text-right">Reported</th>
                  <th className="py-3 px-4 font-bold text-right">Traced</th>
                  <th className="py-3 px-4 font-bold text-right">Frozen</th>
                  <th className="py-3 px-4 font-bold text-right">Recovered</th>
                  <th className="py-3 px-4 font-bold text-right">Untraced</th>
                </tr>
              </thead>
              <tbody className="divide-y-2 divide-black">
                {portfolio.records.map((r: any) => (
                  <tr key={r.recovery_id}>
                    <td className="py-3 px-4">
                      <div className="font-mono font-bold">{r.case_id}</div>
                      <div className="font-mono text-[10px]">
                        {r.institution_name} · {r.account_id || '—'}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <span className="px-2.5 py-0.5 rounded-full border-2 border-black font-mono text-[10px] font-bold uppercase">
                        {r.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-right tabular-nums">₹{r.reported_amount}</td>
                    <td className="py-3 px-4 font-mono text-right tabular-nums">₹{r.traced_amount}</td>
                    <td className="py-3 px-4 font-mono text-right tabular-nums">₹{r.frozen_amount}</td>
                    <td className="py-3 px-4 font-mono text-right font-bold tabular-nums">₹{r.recovered_amount}</td>
                    <td className="py-3 px-4 font-mono text-right tabular-nums">₹{r.untraced_amount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
