import React, { useCallback, useEffect, useState } from 'react';
import { Upload, Download, History } from 'lucide-react';
import { apiClient } from '../api/client';
import { InvestigationCaseSummary } from '../types';
import { formatDateTime } from '../labels';

/** Module L: Digital Evidence Management Vault (Immutable SHA-256 Storage + Access History). */
export const EvidenceVaultPage: React.FC = () => {
  const [items, setItems] = useState<any[]>([]);
  const [cases, setCases] = useState<InvestigationCaseSummary[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [caseId, setCaseId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [txnId, setTxnId] = useState('');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [historyModal, setHistoryModal] = useState<any | null>(null);

  const load = useCallback(async () => {
    try {
      const [evList, caseList] = await Promise.all([
        apiClient.listEvidence(),
        apiClient.getInvestigations({ limit: 100 }),
      ]);
      setItems(evList);
      setCases(caseList);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.uploadEvidence({
        file,
        case_id: caseId || undefined,
        account_id: accountId || undefined,
        txn_id: txnId || undefined,
        description,
        tags,
      });
      setNotice(`Stored immutable evidence ${res.evidence_id} (SHA-256: ${res.sha256_hash.slice(0, 16)}…).`);
      setFile(null);
      setDescription('');
      setTags('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const inspectHistory = async (evidenceId: string) => {
    try {
      setHistoryModal(await apiClient.getEvidenceHistory(evidenceId));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-5">
      <div className="pb-4 border-b-2 border-dashed border-black">
        <span className="inline-block font-mono text-[10px] font-bold uppercase tracking-widest px-3 py-0.5 rounded-full border-2 border-black bg-white mb-1.5">
          MODULE L · IMMUTABLE EVIDENCE VAULT
        </span>
        <h1 className="font-display text-2xl font-bold uppercase tracking-tight">Evidence Management</h1>
        <p className="font-mono text-xs mt-1">
          CRYPTOGRAPHIC SHA-256 HASHING · CASE / ACCOUNT / TXN LINKAGE · ACCESS AUDIT LOGS
        </p>
      </div>

      {notice && (
        <div className="px-5 py-3 rounded-full border-2 border-black bg-white shadow-brutal-sm font-mono text-xs">
          <strong>[STORED]</strong> {notice}
        </div>
      )}
      {error && (
        <div className="px-5 py-3 rounded-full border-2 border-black bg-black text-white font-mono text-xs">
          <strong>[ERROR]</strong> {error}
        </div>
      )}

      {/* Upload Form */}
      <form onSubmit={handleUpload} className="brutal-card p-6 space-y-4">
        <h2 className="font-display text-sm font-bold uppercase">Attach New Supporting Evidence</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block font-mono text-[10px] font-bold uppercase mb-1 pl-2">File *</label>
            <input
              type="file"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="w-full px-3.5 py-2 rounded-full border-2 border-black bg-white font-mono text-xs"
              required
            />
          </div>
          <div>
            <label className="block font-mono text-[10px] font-bold uppercase mb-1 pl-2">Link to Case</label>
            <select
              value={caseId}
              onChange={(e) => setCaseId(e.target.value)}
              className="w-full px-4 py-2.5 rounded-full border-2 border-black bg-white font-mono text-xs font-bold"
            >
              <option value="">Unassigned / General</option>
              {cases.map((c) => (
                <option key={c.case_id} value={c.case_id}>
                  {c.case_id} · {c.subject_name || c.title || 'Case'}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-mono text-[10px] font-bold uppercase mb-1 pl-2">Tags (comma-separated)</label>
            <input
              type="text"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="statement, kyc, ncrp"
              className="w-full px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <input
            type="text"
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            placeholder="Linked Account ID (optional)"
            className="px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs"
          />
          <input
            type="text"
            value={txnId}
            onChange={(e) => setTxnId(e.target.value)}
            placeholder="Linked Txn ID (optional)"
            className="px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs"
          />
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Evidence description / investigator note"
            className="px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs"
          />
        </div>

        <button
          type="submit"
          disabled={!file || busy}
          className="px-5 py-2 bg-black text-white font-mono text-xs font-bold uppercase brutal-btn hover:bg-white hover:text-black disabled:opacity-40 inline-flex items-center gap-1.5"
        >
          <Upload className="h-3.5 w-3.5" />
          {busy ? 'Hashing & Storing…' : 'Upload to Vault'}
        </button>
      </form>

      {/* Vault List */}
      <div className="brutal-card overflow-hidden">
        <div className="px-5 py-3.5 bg-black text-white font-mono text-xs font-bold uppercase">
          Stored Evidence Items ({items.length})
        </div>
        {items.length === 0 ? (
          <div className="p-10 text-center font-mono text-xs">
            NO DIGITAL EVIDENCE UPLOADED YET. ATTACH STATEMENTS, SCREENSHOTS, OR COMPLAINT COPIES ABOVE.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b-2 border-black font-mono uppercase text-[11px]">
                  <th className="py-3 px-4 font-bold">Evidence ID / File</th>
                  <th className="py-3 px-4 font-bold">Links</th>
                  <th className="py-3 px-4 font-bold">SHA-256 Hash</th>
                  <th className="py-3 px-4 font-bold">Uploaded</th>
                  <th className="py-3 px-4 text-right font-bold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y-2 divide-black">
                {items.map((ev) => (
                  <tr key={ev.evidence_id} className="bg-white">
                    <td className="py-3 px-4">
                      <div className="font-bold">{ev.filename}</div>
                      <div className="font-mono text-[10px]">
                        {ev.evidence_id} · {(ev.file_size_bytes / 1024).toFixed(1)} KB
                      </div>
                      {ev.description && <div className="text-[11px] mt-0.5">{ev.description}</div>}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] space-y-0.5">
                      {ev.case_id && <div>CASE: {ev.case_id}</div>}
                      {ev.account_id && <div>ACC: {ev.account_id}</div>}
                      {ev.txn_id && <div>TXN: {ev.txn_id}</div>}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] max-w-[160px] truncate" title={ev.sha256_hash}>
                      {ev.sha256_hash}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px]">
                      <div>{ev.uploaded_by}</div>
                      <div>{formatDateTime(ev.created_at)}</div>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
                      <button
                        type="button"
                        onClick={() => inspectHistory(ev.evidence_id)}
                        className="px-3 py-1 rounded-full border-2 border-black font-mono text-[10px] font-bold uppercase hover:bg-black hover:text-white inline-flex items-center gap-1"
                      >
                        <History className="h-3 w-3" /> Log
                      </button>
                      <button
                        type="button"
                        onClick={() => apiClient.downloadEvidence(ev.evidence_id, ev.filename)}
                        className="px-3 py-1 rounded-full border-2 border-black bg-black text-white font-mono text-[10px] font-bold uppercase hover:bg-white hover:text-black inline-flex items-center gap-1"
                      >
                        <Download className="h-3 w-3" /> Download
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {historyModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={(e) => e.target === e.currentTarget && setHistoryModal(null)}
        >
          <div className="bg-white border-[3px] border-black rounded-3xl max-w-lg w-full shadow-brutal-lg overflow-hidden">
            <div className="px-5 py-3.5 bg-black text-white flex items-center justify-between">
              <span className="font-mono text-xs font-bold uppercase">
                Access History · {historyModal.evidence.evidence_id}
              </span>
              <button
                type="button"
                onClick={() => setHistoryModal(null)}
                className="px-2.5 py-0.5 rounded-full border border-white font-mono text-xs"
              >
                Close
              </button>
            </div>
            <ul className="p-5 divide-y divide-black font-mono text-xs max-h-80 overflow-y-auto">
              {(historyModal.access_history || []).map((h: any) => (
                <li key={h.id} className="py-2.5 space-y-0.5">
                  <div className="flex justify-between font-bold">
                    <span>
                      {h.action} · {h.actor}
                    </span>
                    <span>{formatDateTime(h.timestamp)}</span>
                  </div>
                  <div className="text-[11px]">{h.notes}</div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
};
