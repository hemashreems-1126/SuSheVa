import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { apiClient } from '../../api/client';
import { getAnalystAuditId } from '../../auth/demoAuth';
import { SourceTag } from '../ui';

type Kind = 'REVERSE' | 'FACT';

export const DisagreeModal: React.FC<{ caseId: string; filingDecision?: string | null; open: boolean; onClose: () => void; onDone: () => void }> = ({ caseId, filingDecision, open, onClose, onDone }) => {
  const [sugg, setSugg] = useState<any>(null);
  const [kind, setKind] = useState<Kind>('REVERSE');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const isStr = filingDecision === 'FILE_STR';

  useEffect(() => {
    if (!open) return;
    setKind('REVERSE'); setReason(''); setErr(null); setSugg(null);
    apiClient.getDisagreeSuggestions(caseId).then(setSugg).catch(() => setSugg({ suggestions: [] }));
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, caseId, onClose]);

  if (!open) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) { setErr('Pick or write a reason first.'); return; }
    setBusy(true); setErr(null);
    try {
      await apiClient.submitFeedback(caseId, {
        feedback_type: kind === 'REVERSE' ? 'OVERRIDE' : 'DISAGREE',
        adjusted_decision: kind === 'REVERSE' ? (isStr ? 'NO_FILE' : 'FILE_STR') : undefined,
        notes: reason.trim(),
        investigator_id: getAnalystAuditId(),
      });
      onDone();
      onClose();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-navy-950/50 p-4" role="dialog" aria-modal="true" aria-labelledby="dis-title" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form onSubmit={submit} className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-start justify-between border-b border-line px-6 py-4">
          <div><h2 id="dis-title" className="text-lg font-semibold">Disagree with the AI</h2><p className="text-xs text-slate-500">Recorded in the audit chain for {caseId}</p></div>
          <button type="button" className="btn-secondary !px-2" onClick={onClose} aria-label="Close"><X className="h-4 w-4" /></button>
        </div>
        <div className="space-y-5 px-6 py-5">
          <fieldset className="grid gap-2 sm:grid-cols-2">
            <legend className="mb-2 text-sm font-semibold">What's wrong?</legend>
            {([
              ['REVERSE', isStr ? "It shouldn't be filed" : 'It should be filed', isStr ? 'Close with a memo instead' : 'Escalate it as an STR'],
              ['FACT', 'A fact is wrong', 'Keep the decision, flag the error'],
            ] as const).map(([k, title, hint]) => (
              <label key={k} className={`cursor-pointer rounded-xl border p-3 ${kind === k ? 'border-brand bg-brand-50 ring-1 ring-brand' : 'border-line hover:bg-slate-50'}`}>
                <input type="radio" name="kind" className="sr-only" checked={kind === k} onChange={() => setKind(k)} />
                <span className="block text-sm font-semibold">{title}</span>
                <span className="block text-xs text-slate-600">{hint}</span>
              </label>
            ))}
          </fieldset>
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-sm font-semibold">Reason</p>
              {sugg?.generated_by && <SourceTag generatedBy={sugg.generated_by} />}
            </div>
            <div className="mb-2 flex flex-wrap gap-2">
              {!sugg ? <div className="skeleton h-7 w-64" /> : (sugg.suggestions || []).map((s: string) => (
                <button type="button" key={s} onClick={() => setReason(s)} className={`rounded-full border px-3 py-1.5 text-left text-xs font-medium ${reason === s ? 'border-brand bg-brand-50 text-brand-700' : 'border-line hover:border-brand'}`}>{s}</button>
              ))}
            </div>
            <textarea value={reason} onChange={(e) => { setReason(e.target.value); setErr(null); }} rows={3} placeholder="Pick a suggestion above or write your own"
              aria-label="Reason for disagreeing" className="w-full rounded-lg border border-line p-3 text-sm outline-none focus:border-brand" />
            {err && <p className="mt-1 text-sm text-red-700" role="alert">{err}</p>}
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t border-line bg-slate-50 px-6 py-3">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-navy" disabled={busy}>{busy ? 'Saving…' : 'Record disagreement'}</button>
        </div>
      </form>
    </div>
  );
};
