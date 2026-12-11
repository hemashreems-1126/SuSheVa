import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Upload, RefreshCw, ArrowRight, Plug } from 'lucide-react';
import { apiClient } from '../api/client';
import { formatDateTime } from '../labels';

/** Module A: Transaction Explorer & Multi-Format Data Ingestion (CSV, JSON, Excel + Synthetic Connector). */
export const TransactionExplorerPage: React.FC<{ initialSearch?: string; embedded?: boolean }> = ({ initialSearch = '', embedded = false }) => {
  const navigate = useNavigate();
  const [txns, setTxns] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState(initialSearch);
  const [txnType, setTxnType] = useState('');
  const [minAmount, setMinAmount] = useState('');

  // Ingestion state
  const [tab, setTab] = useState<'explorer' | 'ingest' | 'batches'>('explorer');
  const [file, setFile] = useState<File | null>(null);
  const [institution, setInstitution] = useState('Susheva Bank');
  const [preview, setPreview] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [batches, setBatches] = useState<any[]>([]);

  const loadTxns = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getTransactions({
        search: search.trim() || undefined,
        txn_type: txnType || undefined,
        min_amount: minAmount ? Number(minAmount) : undefined,
        limit: 100,
      });
      setTxns(res.transactions || []);
      setTotal(res.total || 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [search, txnType, minAmount]);

  const loadBatches = useCallback(async () => {
    try {
      setBatches(await apiClient.getIngestionBatches());
    } catch {
      setBatches([]);
    }
  }, []);

  useEffect(() => {
    loadTxns();
  }, [loadTxns]);

  useEffect(() => {
    if (tab === 'batches') loadBatches();
  }, [tab, loadBatches]);

  const handlePreview = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.previewUpload(file, institution);
      setPreview(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCommit = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.importUpload(file, institution);
      setNotice(
        `Imported ${res.imported_rows} transaction(s) in batch ${res.batch_id} (${res.duplicate_rows} duplicates, ${res.invalid_rows} invalid rows preserved in batch log).`,
      );
      setPreview(null);
      setFile(null);
      await loadTxns();
      await loadBatches();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleConnectorSync = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.syncSyntheticConnector();
      setNotice(
        `Synthetic connector ingested ${res.imported_rows} demo transactions (Origin Txn: ${res.sample_origin_txn_id}). ${res.connector_notice}`,
      );
      await loadTxns();
      await loadBatches();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b-2 border-dashed border-black">
        {embedded ? <p className="text-sm text-slate-600">{total.toLocaleString('en-IN')} transactions in the ledger</p> : (
        <div>
          <span className="inline-block font-mono text-[10px] font-bold uppercase tracking-widest px-3 py-0.5 rounded-full border-2 border-black bg-white mb-1.5">
            MODULE A · LEDGER &amp; INGESTION
          </span>
          <h1 className="font-display text-2xl font-bold uppercase tracking-tight">Transaction Explorer</h1>
          <p className="font-mono text-xs mt-1">
            {total.toLocaleString('en-IN')} TRANSACTIONS · CSV / JSON / EXCEL VALIDATION &amp; NORMALIZATION
          </p>
        </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleConnectorSync}
            disabled={busy}
            className="px-4 py-2 bg-white text-black font-mono text-xs font-bold uppercase brutal-btn hover:bg-black hover:text-white inline-flex items-center gap-1.5"
          >
            <Plug className="h-3.5 w-3.5" />
            Sync Demo Feed
          </button>
          <button
            type="button"
            onClick={loadTxns}
            disabled={loading}
            className="px-4 py-2 bg-black text-white font-mono text-xs font-bold uppercase brutal-btn hover:bg-white hover:text-black inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {notice && (
        <div className="px-5 py-3 rounded-2xl border-2 border-black bg-white shadow-brutal-sm font-mono text-xs">
          <strong>[INGESTED]</strong> {notice}
        </div>
      )}
      {error && (
        <div className="px-5 py-3 rounded-full border-2 border-black bg-black text-white font-mono text-xs">
          <strong>[ERROR]</strong> {error}
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['explorer', `Ledger Explorer (${total})`],
            ['ingest', 'Upload Dataset (CSV / JSON / XLSX)'],
            ['batches', 'Ingestion History'],
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`px-4 py-2 rounded-full border-2 border-black font-mono text-xs font-bold uppercase ${
              tab === k ? 'bg-black text-white shadow-brutal-sm' : 'bg-white text-black hover:bg-black hover:text-white'
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {tab === 'explorer' && (
        <>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex-1 min-w-[220px] relative">
              <Search className="h-4 w-4 text-black absolute left-4 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search txn ID, account, UTR/reference, or institution…"
                className="w-full pl-10 pr-4 py-2.5 rounded-full bg-white border-2 border-black font-mono text-xs"
              />
            </div>
            <select
              aria-label="Filter by transaction type"
              value={txnType}
              onChange={(e) => setTxnType(e.target.value)}
              className="px-4 py-2.5 rounded-full bg-white border-2 border-black font-mono text-xs font-bold uppercase"
            >
              <option value="">All types</option>
              <option value="UPI">UPI</option>
              <option value="IMPS">IMPS</option>
              <option value="NEFT">NEFT</option>
              <option value="WIRE">WIRE</option>
              <option value="CASH_DEPOSIT">CASH DEPOSIT</option>
            </select>
            <input
              type="number"
              value={minAmount}
              onChange={(e) => setMinAmount(e.target.value)}
              placeholder="Min ₹"
              className="w-32 px-4 py-2.5 rounded-full bg-white border-2 border-black font-mono text-xs"
            />
          </div>

          <div className="brutal-card overflow-hidden">
            {loading ? (
              <div className="p-10 text-center font-mono text-xs">LOADING TRANSACTIONS…</div>
            ) : txns.length === 0 ? (
              <div className="p-10 text-center font-mono text-xs">NO TRANSACTIONS MATCH THESE FILTERS.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b-2 border-black bg-black text-white font-mono uppercase text-[11px]">
                      <th className="py-3 px-4 font-bold">Txn ID</th>
                      <th className="py-3 px-4 font-bold">Sender → Receiver</th>
                      <th className="py-3 px-4 font-bold text-right">Amount (INR)</th>
                      <th className="py-3 px-4 font-bold">Type</th>
                      <th className="py-3 px-4 font-bold">Institution / Ref</th>
                      <th className="py-3 px-4 font-bold">Time</th>
                      <th className="py-3 px-4 text-right font-bold">Trace</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y-2 divide-black">
                    {txns.map((t) => (
                      <tr key={t.txn_id} className="bg-white hover:bg-black/5">
                        <td className="py-3 px-4 font-mono font-bold whitespace-nowrap">{t.txn_id}</td>
                        <td className="py-3 px-4 font-mono whitespace-nowrap">
                          {t.sender_account_id} → {t.receiver_account_id}
                        </td>
                        <td className="py-3 px-4 font-mono font-bold tabular-nums text-right whitespace-nowrap">
                          ₹{Number(t.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span className="px-2.5 py-0.5 rounded-full border border-black font-mono text-[10px] font-bold uppercase">
                            {t.txn_type}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <div className="font-medium">{t.source_institution}</div>
                          {t.payment_reference && <div className="font-mono text-[10px]">{t.payment_reference}</div>}
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] whitespace-nowrap">
                          {formatDateTime(t.timestamp)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => navigate(`/search?q=${encodeURIComponent(t.receiver_account_id)}`)}
                            className="px-3 py-1 rounded-full border-2 border-black bg-white hover:bg-black hover:text-white font-mono text-[10px] font-bold uppercase inline-flex items-center gap-1"
                          >
                            Receiver <ArrowRight className="h-3 w-3" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {tab === 'ingest' && (
        <div className="brutal-card p-6 space-y-5">
          <div>
            <h2 className="font-display text-base font-bold uppercase">Upload &amp; Validate Bank Statement</h2>
            <p className="font-mono text-xs mt-1">
              Supports .csv, .json, and .xlsx. Preview detects missing columns, bad timestamps/amounts, and duplicates
              before writing to the ledger.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block font-mono text-[11px] font-bold uppercase mb-1.5 pl-2">Dataset File *</label>
              <input
                type="file"
                accept=".csv,.json,.xlsx"
                onChange={(e) => {
                  setFile(e.target.files?.[0] || null);
                  setPreview(null);
                }}
                className="w-full px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs"
              />
            </div>
            <div>
              <label className="block font-mono text-[11px] font-bold uppercase mb-1.5 pl-2">
                Source Institution
              </label>
              <input
                type="text"
                value={institution}
                onChange={(e) => setInstitution(e.target.value)}
                className="w-full px-4 py-2.5 rounded-full border-2 border-black bg-white font-mono text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={!file || busy}
              onClick={handlePreview}
              className="px-5 py-2 bg-white text-black font-mono text-xs font-bold uppercase brutal-btn hover:bg-black hover:text-white disabled:opacity-40 inline-flex items-center gap-1.5"
            >
              <Upload className="h-3.5 w-3.5" />
              {busy ? 'Validating…' : '1. Preview & Validate'}
            </button>
            {preview && preview.valid_rows > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={handleCommit}
                className="px-5 py-2 bg-black text-white font-mono text-xs font-bold uppercase brutal-btn hover:bg-white hover:text-black disabled:opacity-40"
              >
                2. Commit {preview.valid_rows} Valid Row(s)
              </button>
            )}
          </div>

          {preview && (
            <div className="space-y-4 pt-3 border-t-2 border-dashed border-black">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="p-4 rounded-2xl border-2 border-black">
                  <div className="font-mono text-[10px] uppercase">Total rows</div>
                  <div className="font-mono text-xl font-bold">{preview.total_rows}</div>
                </div>
                <div className="p-4 rounded-2xl border-2 border-black bg-black text-white">
                  <div className="font-mono text-[10px] uppercase">Valid rows</div>
                  <div className="font-mono text-xl font-bold">{preview.valid_rows}</div>
                </div>
                <div className="p-4 rounded-2xl border-2 border-dashed border-black">
                  <div className="font-mono text-[10px] uppercase">Duplicates</div>
                  <div className="font-mono text-xl font-bold">{preview.duplicate_rows}</div>
                </div>
                <div className="p-4 rounded-2xl border-2 border-dashed border-black">
                  <div className="font-mono text-[10px] uppercase">Invalid rows</div>
                  <div className="font-mono text-xl font-bold">{preview.invalid_rows}</div>
                </div>
              </div>

              {preview.validation_errors?.length > 0 && (
                <div className="p-4 rounded-2xl border-2 border-black space-y-2">
                  <div className="font-mono text-xs font-bold uppercase">
                    Validation Errors &amp; Duplicates (Not Silently Discarded)
                  </div>
                  <ul className="space-y-1 font-mono text-xs max-h-48 overflow-y-auto">
                    {preview.validation_errors.map((e: any, idx: number) => (
                      <li key={idx}>
                        Row #{e.row_number} {e.txn_id ? `(${e.txn_id})` : ''}: {(e.errors || []).join(' ')}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {tab === 'batches' && (
        <div className="brutal-card overflow-hidden">
          {batches.length === 0 ? (
            <div className="p-10 text-center font-mono text-xs">
              NO INGESTION BATCHES YET. UPLOAD A DATASET OR CLICK “SYNC DEMO FEED”.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b-2 border-black bg-black text-white font-mono uppercase text-[11px]">
                    <th className="py-3 px-4 font-bold">Batch ID</th>
                    <th className="py-3 px-4 font-bold">Source</th>
                    <th className="py-3 px-4 font-bold">Format</th>
                    <th className="py-3 px-4 font-bold text-right">Imported / Total</th>
                    <th className="py-3 px-4 font-bold text-right">Dup / Invalid</th>
                    <th className="py-3 px-4 font-bold">By</th>
                    <th className="py-3 px-4 font-bold text-right">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y-2 divide-black">
                  {batches.map((b) => (
                    <tr key={b.batch_id} className="bg-white">
                      <td className="py-3 px-4 font-mono font-bold">{b.batch_id}</td>
                      <td className="py-3 px-4">{b.source_name}</td>
                      <td className="py-3 px-4 font-mono font-bold">{b.file_format}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {b.imported_rows} / {b.total_rows}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {b.duplicate_rows} / {b.invalid_rows}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px]">{b.uploaded_by}</td>
                      <td className="py-3 px-4 text-right font-mono text-[11px]">{formatDateTime(b.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
