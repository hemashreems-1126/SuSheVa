import React, { useState } from 'react';
import { Copy, Check, Download } from 'lucide-react';
import { TIER_LABEL } from '../labels';

interface SarReportViewerProps {
  reportText?: string;
  sarJson?: Record<string, any>;
  caseId: string;
}

export const SarReportViewer: React.FC<SarReportViewerProps> = ({ reportText, sarJson, caseId }) => {
  const [copied, setCopied] = useState(false);
  const [showRaw, setShowRaw] = useState(true);

  const handleCopy = () => {
    if (!reportText) return;
    navigator.clipboard.writeText(reportText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    if (!reportText) return;
    const blob = new Blob([reportText], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const element = document.createElement('a');
    element.href = url;
    element.download = `SUSHEVA_STR_${caseId}_DRAFT.md`;
    document.body.appendChild(element);
    element.click();
    document.body.removeChild(element);
    URL.revokeObjectURL(url);
  };

  if (!reportText) {
    return (
      <div className="p-8 text-center font-mono text-xs border-2 border-dashed border-black rounded-3xl bg-white">
        NO REPORT GENERATED FOR THIS CASE.
      </div>
    );
  }

  const decision = sarJson?.filing_decision;
  const verification = sarJson?.verification;
  const claims: any[] = sarJson?.claims ?? [];
  const isStr = sarJson?.report_type === 'STR_DRAFT';
  const blocked = verification?.approval_status === 'BLOCKED_UNVERIFIED_CLAIMS';
  const completeness = verification?.completeness;

  return (
    <div className="space-y-5">
      {/* Summary Cards */}
      {decision && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div
            className={`p-5 rounded-3xl border-2 border-black shadow-brutal-sm ${
              isStr ? 'bg-black text-white' : 'bg-white text-black'
            }`}
          >
            <div className="font-mono text-[10px] font-bold uppercase tracking-wider">Filing decision</div>
            <div className="mt-1 font-display text-base font-bold uppercase">
              {isStr ? 'File STR with FIU-IND' : 'Do not file — memo'}
            </div>
            {decision.tier && (
              <div className="text-xs font-mono mt-1 uppercase">
                {TIER_LABEL[decision.tier] ?? decision.tier}
              </div>
            )}
          </div>

          <div
            className={`p-5 rounded-3xl border-2 border-black shadow-brutal-sm ${
              blocked ? 'bg-black text-white' : 'bg-white text-black'
            }`}
          >
            <div className="font-mono text-[10px] font-bold uppercase tracking-wider">Ledger fact check</div>
            <div className="mt-1 text-base font-bold font-mono tabular-nums">
              {blocked ? '[!] ' : '[✓] '}
              {verification?.verified_claims}/{verification?.total_claims} VERIFIED
            </div>
            <div className="text-xs mt-1">
              {blocked ? 'Sign-off blocked until unverified claims are fixed' : 'Ready for Principal Officer sign-off'}
            </div>
          </div>

          <div className="p-5 rounded-3xl border-2 border-black shadow-brutal-sm bg-white text-black">
            <div className="font-mono text-[10px] font-bold uppercase tracking-wider">5W1H completeness</div>
            <div className="mt-1 text-base font-bold font-mono tabular-nums">
              {Math.round((completeness?.score ?? 0) * 100)}%
            </div>
            <div className="flex flex-wrap gap-1.5 mt-2">
              {completeness &&
                Object.entries(completeness.checks as Record<string, boolean>).map(([k, ok]) => (
                  <span
                    key={k}
                    className={`text-[10px] font-mono font-bold uppercase px-2.5 py-0.5 rounded-full border border-black ${
                      ok ? 'bg-white text-black' : 'bg-black text-white'
                    }`}
                  >
                    {ok ? '✓' : '✕'} {k}
                  </span>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* PMLA governance pill notice */}
      <div className="px-5 py-3 rounded-full border-2 border-dashed border-black bg-white font-mono text-xs">
        <strong>[PMLA GOVERNANCE]</strong> Under PMLA, the Susheva Bank Principal Officer decides whether to file and
        authorises final STR submission to FIU-IND.
        {blocked && ' Sign-off is blocked while unverified claims exist.'}
      </div>

      {/* Evidence-linked claims */}
      {claims.length > 0 && (
        <section className="brutal-card overflow-hidden">
          <div className="px-5 py-3.5 border-b-2 border-black bg-black text-white">
            <h4 className="font-mono text-xs font-bold uppercase tracking-wider">Evidence-linked claims</h4>
            <p className="font-mono text-[11px] mt-0.5 opacity-90">
              Every figure below is recomputed deterministically from its cited database records.
            </p>
          </div>
          <ul className="divide-y-2 divide-black">
            {claims.map((c) => {
              const ok = c.status === 'VERIFIED';
              return (
                <li key={c.claim_id} className={`px-5 py-3.5 text-xs ${ok ? 'bg-white text-black' : 'bg-black text-white'}`}>
                  <div className="flex items-start gap-3">
                    <span
                      className={`h-6 w-6 rounded-full font-mono text-[11px] font-bold border-2 flex items-center justify-center shrink-0 ${
                        ok ? 'border-black bg-white text-black' : 'border-white bg-white text-black'
                      }`}
                    >
                      {ok ? '✓' : '✕'}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium">{c.text}</div>
                      <div className="text-[11px] font-mono mt-0.5 opacity-80">
                        {c.category?.toUpperCase()} · {c.evidence_ids?.length ?? 0} LINKED RECORD(S) · {c.claim_id}
                      </div>
                      {!ok &&
                        (c.verification_notes ?? []).map((n: string, i: number) => (
                          <div key={i} className="text-xs font-mono font-bold mt-1 underline">
                            [!] {n}
                          </div>
                        ))}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* Markdown Document Viewer */}
      <section className="brutal-card overflow-hidden">
        <div className="px-5 py-3.5 border-b-2 border-black bg-white flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-mono text-xs font-bold uppercase tracking-wider">
            {isStr ? 'FIU-IND STR Draft (Markdown)' : 'Alert Closure Memo (Markdown)'}
          </h4>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowRaw(!showRaw)}
              className="px-3.5 py-1.5 bg-white text-black font-mono text-xs font-bold uppercase brutal-btn hover:bg-black hover:text-white"
            >
              {showRaw ? 'Collapse' : 'Expand'}
            </button>
            <button
              type="button"
              onClick={handleCopy}
              className="px-3.5 py-1.5 bg-white text-black font-mono text-xs font-bold uppercase brutal-btn hover:bg-black hover:text-white inline-flex items-center gap-1.5"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="px-4 py-1.5 bg-black text-white font-mono text-xs font-bold uppercase brutal-btn hover:bg-white hover:text-black inline-flex items-center gap-1.5"
            >
              <Download className="h-3.5 w-3.5" />
              Download .md
            </button>
          </div>
        </div>

        {(showRaw || !decision) && (
          <pre className="p-5 bg-white text-black font-mono text-xs leading-relaxed overflow-x-auto whitespace-pre-wrap">
            {reportText}
          </pre>
        )}
      </section>
    </div>
  );
};
