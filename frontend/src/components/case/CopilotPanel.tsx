import React, { useEffect, useRef, useState } from 'react';
import { Send, Sparkles, Wrench, X } from 'lucide-react';
import { apiClient } from '../../api/client';
import { SourceTag } from '../ui';

const SUGGESTED = [
  'Summarise this case in 3 lines',
  'Where did the money go?',
  'Is there any money going round in a loop?',
  'Is this account linked to other cases?',
  'Why did this account get its risk score?',
  'Show transactions above ₹50,000',
];

type Turn = { q: string; a?: any; error?: string };

export const CopilotPanel: React.FC<{ caseId: string; open: boolean; onClose: () => void }> = ({ caseId, open, onClose }) => {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => { setTurns([]); }, [caseId]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [turns]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const ask = async (question: string) => {
    const text = question.trim();
    if (!text || busy) return;
    setQ('');
    setBusy(true);
    setTurns((t) => [...t, { q: text }]);
    try {
      const a = await apiClient.queryAssistant({ question: text, case_id: caseId, session_id: `case-${caseId}` });
      setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, a } : x)));
    } catch (e: any) {
      setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, error: e.message } : x)));
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-labelledby="copilot-title">
      <div className="absolute inset-0 bg-navy-950/30" onClick={onClose} />
      <aside className="absolute right-0 top-0 flex h-full w-full max-w-md flex-col bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div className="flex items-center gap-2">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-50 text-brand"><Sparkles className="h-4 w-4" aria-hidden /></span>
            <div><h2 id="copilot-title" className="font-semibold">Case copilot</h2><p className="text-xs text-slate-500">Answers only from the case's data and tools</p></div>
          </div>
          <button className="btn-secondary !px-2" onClick={onClose} aria-label="Close copilot"><X className="h-4 w-4" /></button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {turns.length === 0 && (
            <div>
              <p className="mb-2 text-sm text-slate-600">Try one of these:</p>
              <div className="flex flex-wrap gap-2">
                {SUGGESTED.map((s) => <button key={s} className="rounded-full border border-line px-3 py-1.5 text-left text-xs font-medium hover:border-brand hover:text-brand" onClick={() => ask(s)}>{s}</button>)}
              </div>
            </div>
          )}
          {turns.map((t, i) => (
            <div key={i} className="space-y-2">
              <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-navy-900 px-3.5 py-2 text-sm text-white">{t.q}</p>
              {t.error ? <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{t.error}</p> : !t.a ? (
                <div className="flex items-center gap-2 text-sm text-slate-500"><span className="h-2 w-2 rounded-full bg-brand pulse-ring" />Running tools…</div>
              ) : (
                <div className="rounded-2xl rounded-bl-sm border border-line bg-slate-50 p-3.5 text-sm">
                  <p className="whitespace-pre-line">{t.a.answer}</p>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    <SourceTag generatedBy={t.a.generated_by === 'rules' ? 'fallback' : t.a.generated_by} />
                  </div>
                  {t.a.tools_executed?.length > 0 && (
                    <p className="mt-2 flex flex-wrap items-center gap-1 text-[11px] text-slate-500"><Wrench className="h-3 w-3" aria-hidden />{t.a.tools_executed.join(' · ')}</p>
                  )}
                  {t.a.supporting_txn_ids?.length > 0 && (
                    <p className="mt-1 break-words text-[11px] text-slate-500">Cited: <span className="font-mono">{t.a.supporting_txn_ids.slice(0, 8).join(', ')}</span></p>
                  )}
                  {t.a.uncertainty_notes?.[0] && <p className="mt-1 text-[11px] text-amber-800">{t.a.uncertainty_notes[0]}</p>}
                </div>
              )}
            </div>
          ))}
          <div ref={endRef} />
        </div>

        <form className="flex gap-2 border-t border-line p-4" onSubmit={(e) => { e.preventDefault(); ask(q); }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about this case" aria-label="Ask the copilot about this case"
            className="flex-1 rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-brand" />
          <button className="btn-primary" disabled={busy || !q.trim()} aria-label="Send"><Send className="h-4 w-4" /></button>
        </form>
      </aside>
    </div>
  );
};
