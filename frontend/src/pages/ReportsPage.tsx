import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { apiClient } from '../api/client';
import { InvestigationCaseSummary } from '../types';

const WORKFLOW_STATES = ['NOT_STARTED', 'DRAFT', 'INTERNAL_REVIEW', 'PO_APPROVED', 'EXPORTED_FOR_FILING'];

/** Modules K & P: Reproducible 15-Section Investigation Dossiers (PDF/CSV/XLSX/JSON) + Internal AML/FIU Review Workflow. */
export const ReportsPage: React.FC = () => {
  const [cases, setCases] = useState<InvestigationCaseSummary[]>([]);
  const [caseId, setCaseId] = useState('');
  const [dossier, setDossier] = useState<any | null>(null);
  const [loading, setLoading] = useState(false);
  const [workflowStatus, setWorkflowStatus] = useState('DRAFT');
  const [workflowNotes, setWorkflowNotes] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiClient
      .getInvestigations({ limit: 100 })
      .then((list) => {
        setCases(list);
        if (list.length > 0) setCaseId(list[0].case_id);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!caseId) return;
    setLoading(true);
    setError(null);
    apiClient
      .getCaseDossier(caseId)
      .then((d) => {
        setDossier(d);
        setWorkflowStatus(d.fiu_workflow_status || 'DRAFT');
      })
      .catch((err) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoading(false));
  }, [caseId]);

  const handleExport = async (fmt: 'pdf' | 'csv' | 'xlsx' | 'json') => {
    if (!caseId) return;
    setError(null);
    try {
      await apiClient.downloadCaseReport(caseId, fmt);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleWorkflowUpdate = async () => {
    if (!caseId) return;
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.updateFiuWorkflow(caseId, workflowStatus, workflowNotes);
      setNotice(`Workflow status updated to ${res.fiu_workflow_status}. ${res.disclaimer}`);
      setWorkflowNotes('');
      const updated = await apiClient.getCaseDossier(caseId);
      setDossier(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b-2 border-dashed border-black">
        <div>
          <span className="inline-block font-mono text-[10px] font-bold uppercase tracking-widest px-3 py-0.5 rounded-full border-2 border-black bg-white mb-1.5">
            MODULES K &amp; P · REPRODUCIBLE REPORTS &amp; AML WORKFLOW
          </span>
          <h1 className="font-display text-2xl font-bold uppercase tracking-tight">Investigation Reports</h1>
          <p className="font-mono text-xs mt-1">
            15-SECTION FORENSIC DOSSIER · EXPORT PDF / EXCEL / CSV / JSON · INTERNAL FIU REVIEW WORKFLOW
          </p>
        </div>

        <select
          aria-label="Select investigation case"
          value={caseId}
          onChange={(e) => setCaseId(e.target.value)}
          className="px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs font-bold"
        >
          {cases.map((c) => (
            <option key={c.case_id} value={c.case_id}>
              {c.case_id} · {c.subject_name || c.title || 'Case'}
            </option>
          ))}
        </select>
      </div>

      {/* Explicit Governance Disclaimer */}
      <div className="px-5 py-3 rounded-2xl border-2 border-dashed border-black bg-white font-mono text-xs">
        <strong>[WORKFLOW SUPPORT ONLY]</strong> SentinelGraph AI prepares internal Susheva Bank review dossiers and
        draft STR packages. It is <strong>NOT</strong> an official FIU-IND integration and never transmits data
        externally.
      </div>

      {notice && (
        <div className="px-5 py-3 rounded-full border-2 border-black bg-white shadow-brutal-sm font-mono text-xs">
          <strong>[UPDATED]</strong> {notice}
        </div>
      )}
      {error && (
        <div className="px-5 py-3 rounded-full border-2 border-black bg-black text-white font-mono text-xs">
          <strong>[ERROR]</strong> {error}
        </div>
      )}

      {/* Export Bar + Internal AML Workflow */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-6 brutal-card p-5 space-y-3">
          <h2 className="font-display text-sm font-bold uppercase border-b-2 border-dashed border-black pb-2">
            Export Reproducible Dossier
          </h2>
          <p className="font-mono text-xs">
            Every export embeds the SHA-256 audit head hash, exact Decimal figures, and human-verification notice.
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            {(['pdf', 'xlsx', 'csv', 'json'] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                disabled={!caseId}
                onClick={() => handleExport(fmt)}
                className={`px-4 py-2 font-mono text-xs font-bold uppercase brutal-btn inline-flex items-center gap-1.5 ${
                  fmt === 'pdf'
                    ? 'bg-black text-white hover:bg-white hover:text-black'
                    : 'bg-white text-black hover:bg-black hover:text-white'
                }`}
              >
                <Download className="h-3.5 w-3.5" />
                {fmt.toUpperCase()}
              </button>
            ))}
          </div>
        </section>

        <section className="lg:col-span-6 brutal-card p-5 space-y-3">
          <h2 className="font-display text-sm font-bold uppercase border-b-2 border-dashed border-black pb-2">
            Internal AML / FIU Review Status
          </h2>
          <div className="flex flex-wrap gap-2">
            <select
              value={workflowStatus}
              onChange={(e) => setWorkflowStatus(e.target.value)}
              className="px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs font-bold"
            >
              {WORKFLOW_STATES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={workflowNotes}
              onChange={(e) => setWorkflowNotes(e.target.value)}
              placeholder="Review note (logged in audit chain)"
              className="flex-1 min-w-[160px] px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs"
            />
            <button
              type="button"
              disabled={!caseId}
              onClick={handleWorkflowUpdate}
              className="px-4 py-2 bg-black text-white font-mono text-xs font-bold uppercase brutal-btn hover:bg-white hover:text-black"
            >
              Save Status
            </button>
          </div>
        </section>
      </div>

      {/* 15-Section Dossier Live Preview */}
      {loading ? (
        <div className="p-10 text-center font-mono text-xs">ASSEMBLING 15-SECTION INVESTIGATION DOSSIER…</div>
      ) : (
        dossier && (
          <div className="brutal-card p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-black pb-3">
              <div>
                <h2 className="font-display text-base font-bold uppercase">
                  15-Section Forensic Preview · {dossier.sections['1_case_overview'].case_id}
                </h2>
                <p className="font-mono text-[11px]">
                  GENERATED BY {dossier.generated_by} · AUDIT CHAIN:{' '}
                  {dossier.audit_chain_verification?.valid ? 'VERIFIED ✓' : 'CHECK'}
                </p>
              </div>
              <span className="px-3 py-1 rounded-full bg-black text-white font-mono text-xs font-bold uppercase">
                {dossier.fiu_workflow_status}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 font-mono text-xs">
              <div className="p-3.5 rounded-2xl border-2 border-black">
                <div className="text-[10px] font-bold uppercase">Reported Fraud</div>
                <div className="text-lg font-bold mt-1">₹{dossier.sections['2_reported_fraud_amount'].amount}</div>
              </div>
              <div className="p-3.5 rounded-2xl border-2 border-black">
                <div className="text-[10px] font-bold uppercase">Traceable Downstream</div>
                <div className="text-lg font-bold mt-1">₹{dossier.sections['10_traceable_amount'].amount}</div>
              </div>
              <div className="p-3.5 rounded-2xl border-2 border-black">
                <div className="text-[10px] font-bold uppercase">Untraced / Retained</div>
                <div className="text-lg font-bold mt-1">₹{dossier.sections['11_untraced_amount'].amount}</div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="p-4 rounded-2xl border-2 border-black space-y-1.5">
                <div className="font-mono font-bold uppercase">Intermediary Accounts &amp; Cycles</div>
                <p className="font-mono">
                  Intermediaries: {(dossier.sections['5_intermediary_accounts'] || []).join(', ') || 'None identified'}
                </p>
                <p className="font-mono">
                  Circular flows detected: {dossier.sections['7_suspicious_patterns'].circular_flows_detected}
                </p>
                <p className="font-mono">
                  Supporting transactions: {(dossier.sections['13_supporting_transaction_references'] || []).length}
                </p>
              </div>

              <div className="p-4 rounded-2xl border-2 border-black space-y-1.5">
                <div className="font-mono font-bold uppercase">Limitations &amp; Uncertainty</div>
                <ul className="list-disc pl-4 space-y-1">
                  {(dossier.sections['14_limitations_and_uncertainty'] || []).map((l: string, i: number) => (
                    <li key={i}>{l}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )
      )}
    </div>
  );
};
