import React, { useEffect, useState } from 'react';
import { Send } from 'lucide-react';
import { apiClient } from '../api/client';
import { InvestigationCaseSummary } from '../types';

const SUGGESTED_PROMPTS = [
  'Where did the original fraud money go?',
  'Identify possible circular fund movements.',
  'Which accounts are connected to multiple cases?',
  'Show all transactions above 50000.',
  'Generate a summary of this investigation.',
  'Explain why this account received its risk score.',
];

/** Module J: Grounded Tool-Backed Natural Language Investigation Assistant. */
export const AssistantPage: React.FC = () => {
  const [cases, setCases] = useState<InvestigationCaseSummary[]>([]);
  const [caseId, setCaseId] = useState('');
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiClient
      .getInvestigations({ limit: 50 })
      .then((list) => {
        setCases(list);
        if (list.length > 0 && !caseId) setCaseId(list[0].case_id);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!caseId) return;
    apiClient
      .getAssistantHistory(caseId, 'default')
      .then(setMessages)
      .catch(() => setMessages([]));
  }, [caseId]);

  const ask = async (promptText?: string) => {
    const q = (promptText ?? question).trim();
    if (!q) return;
    setBusy(true);
    setError(null);
    if (!promptText) setQuestion('');
    try {
      const res = await apiClient.queryAssistant({
        question: q,
        case_id: caseId || undefined,
        session_id: 'default',
      });
      setMessages((prev) => [
        ...prev,
        { id: Date.now(), role: 'user', content: q },
        {
          id: Date.now() + 1,
          role: 'assistant',
          content: res.answer,
          tools_used: res.tools_executed,
          citations: {
            txn_ids: res.supporting_txn_ids,
            accounts: res.supporting_accounts,
            uncertainty_notes: res.uncertainty_notes,
          },
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b-2 border-dashed border-black">
        <div>
          <span className="inline-block font-mono text-[10px] font-bold uppercase tracking-widest px-3 py-0.5 rounded-full border-2 border-black bg-white mb-1.5">
            MODULE J · TOOL-BACKED NL ASSISTANT
          </span>
          <h1 className="font-display text-2xl font-bold uppercase tracking-tight">
            AI Investigation Assistant
          </h1>
          <p className="font-mono text-xs mt-1">
            GROUNDED EXCLUSIVELY IN VALIDATED SQL &amp; GRAPH TOOLS · NEVER FABRICATES TRANSACTIONS
          </p>
        </div>

        <select
          aria-label="Scope assistant to case"
          value={caseId}
          onChange={(e) => setCaseId(e.target.value)}
          className="px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs font-bold"
        >
          <option value="">All authorized ledger (global)</option>
          {cases.map((c) => (
            <option key={c.case_id} value={c.case_id}>
              {c.case_id} · {c.subject_name || c.title || 'Case'}
            </option>
          ))}
        </select>
      </div>

      {/* Quick Prompts */}
      <div className="flex flex-wrap gap-2">
        {SUGGESTED_PROMPTS.map((p) => (
          <button
            key={p}
            type="button"
            disabled={busy}
            onClick={() => ask(p)}
            className="px-3.5 py-1.5 rounded-full border-2 border-black bg-white hover:bg-black hover:text-white font-mono text-[11px] font-bold transition-colors"
          >
            {p}
          </button>
        ))}
      </div>

      {error && (
        <div className="px-5 py-3 rounded-full border-2 border-black bg-black text-white font-mono text-xs">
          <strong>[ERROR]</strong> {error}
        </div>
      )}

      {/* Conversation Transcript */}
      <div className="brutal-card p-5 space-y-4 min-h-[340px] max-h-[520px] overflow-y-auto">
        {messages.length === 0 ? (
          <div className="py-12 text-center font-mono text-xs space-y-2">
            <p className="font-bold uppercase">ASK A QUESTION ABOUT THIS CASE OR CLICK A PROMPT ABOVE.</p>
            <p>Every response lists the exact tools executed, transaction IDs cited, and uncertainty notes.</p>
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className={`p-4 rounded-3xl border-2 border-black space-y-2 ${
                m.role === 'user' ? 'bg-black text-white ml-8' : 'bg-white text-black mr-8'
              }`}
            >
              <div className="font-mono text-[10px] font-bold uppercase opacity-80">
                {m.role === 'user' ? 'INVESTIGATOR' : 'SENTINELGRAPH ASSISTANT'}
              </div>
              <p className="text-sm leading-relaxed">{m.content}</p>
              {m.tools_used?.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {m.tools_used.map((t: string, i: number) => (
                    <span key={i} className="px-2.5 py-0.5 rounded-full border border-black font-mono text-[10px] font-bold">
                      TOOL: {t}
                    </span>
                  ))}
                </div>
              )}
              {m.citations?.txn_ids?.length > 0 && (
                <div className="font-mono text-[10px] pt-1 border-t border-dashed border-black">
                  <strong>CITED TXNS:</strong> {m.citations.txn_ids.slice(0, 10).join(', ')}
                </div>
              )}
              {m.citations?.uncertainty_notes?.length > 0 && (
                <div className="font-mono text-[10px] opacity-85">
                  <strong>UNCERTAINTY:</strong> {m.citations.uncertainty_notes.join(' ')}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Input Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask();
        }}
        className="flex gap-2.5"
      >
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about fund flows, risk scores, thresholds, cycles, or cross-case overlaps…"
          className="flex-1 px-5 py-3 rounded-full border-2 border-black bg-white font-mono text-xs focus:outline-none focus:shadow-brutal-sm"
        />
        <button
          type="submit"
          disabled={busy || !question.trim()}
          className="px-6 py-3 bg-black text-white font-mono text-xs font-bold uppercase brutal-btn hover:bg-white hover:text-black disabled:opacity-40 inline-flex items-center gap-1.5"
        >
          <Send className="h-3.5 w-3.5" />
          {busy ? 'Querying…' : 'Ask'}
        </button>
      </form>
    </div>
  );
};
