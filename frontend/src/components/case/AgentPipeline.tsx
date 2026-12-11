import React, { useEffect, useMemo, useState } from 'react';
import { Check, Cpu, Sparkles } from 'lucide-react';
import { AgentStep } from '../../types';

/** The 15 LangGraph agents, in the order they run. */
const STEPS: Array<{ match: string; label: string; detail: string }> = [
  { match: 'SupervisorAgent', label: 'Supervisor', detail: 'Starts and routes the investigation' },
  { match: 'InvestigationPlanner', label: 'Planner', detail: 'Writes the investigation plan' },
  { match: 'HypothesisGenerationAgent', label: 'Hypotheses', detail: 'Suspicious vs legitimate explanations' },
  { match: 'EvidenceRetrievalAgent', label: 'Evidence', detail: 'Pulls the ledger rows' },
  { match: 'GraphRelationshipAgent', label: 'Money network', detail: 'Maps who paid whom' },
  { match: 'BehaviorAnalysisAgent', label: 'Behaviour', detail: "Compares with the account's 45-day baseline" },
  { match: 'DocumentAnalysisAgent', label: 'KYC', detail: 'Reads the KYC profile and notes' },
  { match: 'ExternalIntelligenceAgent', label: 'Screening', detail: 'PEP / sanctions screening (mock)' },
  { match: 'CaseAssemblyAgent', label: 'Assembly', detail: 'Combines all findings' },
  { match: 'AnalysisReasoningAgent', label: 'Reasoning', detail: 'Tests each hypothesis' },
  { match: 'RiskAssignmentAgent', label: 'Risk score', detail: 'Deterministic risk score' },
  { match: 'FilingDecisionAgent', label: 'Filing decision', detail: 'File STR (tier) or don’t file' },
  { match: 'ReportDraftingAgent', label: 'STR draft', detail: 'Writes the report or closure memo' },
  { match: 'FactCheckerAgent', label: 'Fact check', detail: 'Re-computes every claim from the ledger' },
  { match: 'AuditingAgent', label: 'Audit chain', detail: 'SHA-256 hash-chains every step' },
];

type StepState = { done: boolean; llm: 'ok' | 'fallback' | null; ms: number; runs: number; summary?: string };

export const AgentPipeline: React.FC<{ trail?: AgentStep[] }> = ({ trail }) => {
  const states = useMemo(() => {
    const out: StepState[] = STEPS.map(() => ({ done: false, llm: null, ms: 0, runs: 0 }));
    let last = -1;
    for (const step of trail || []) {
      const name = (step as any).agent_name as string;
      if (name?.startsWith('LLM (')) {
        if (last >= 0) out[last].llm = name.includes('fallback') ? (out[last].llm === 'ok' ? 'ok' : 'fallback') : 'ok';
        continue;
      }
      const i = STEPS.findIndex((s) => name?.startsWith(s.match));
      if (i >= 0) {
        out[i].done = true;
        out[i].runs += 1;
        out[i].ms += Number((step as any).duration_ms || 0);
        out[i].summary = (step as any).summary;
        last = i;
      }
    }
    return out;
  }, [trail]);

  // Replay the run: steps light up one after another when the case opens.
  const [shown, setShown] = useState(0);
  useEffect(() => {
    setShown(0);
    const t = window.setInterval(() => setShown((n) => (n >= STEPS.length ? n : n + 1)), 90);
    return () => window.clearInterval(t);
  }, [trail]);

  const llmCount = states.filter((s) => s.llm === 'ok').length;
  const loops = states[9]?.runs > 1 ? states[9].runs : 0;

  return (
    <section className="card card-pad" aria-label="AI investigation pipeline">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">How the AI investigated this case</h2>
        <div className="flex flex-wrap gap-2 text-xs">
          <span className="chip-teal"><Sparkles className="h-3 w-3" aria-hidden />{llmCount} steps used the language model</span>
          {loops > 0 && <span className="chip-blue">Re-investigated {loops - 1}×</span>}
          <span className="chip-slate"><Cpu className="h-3 w-3" aria-hidden />15 agents</span>
        </div>
      </div>
      <ol className="flex gap-2 overflow-x-auto pb-2">
        {STEPS.map((s, i) => {
          const st = states[i];
          const visible = i < shown;
          return (
            <li key={s.label} className="min-w-[118px] flex-1" title={st.summary || s.detail}>
              <div className={`h-1.5 rounded-full transition-colors duration-300 ${visible && st.done ? 'bg-brand' : 'bg-slate-200'}`} />
              <div className="mt-2 flex items-center gap-1.5">
                <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10px] font-bold transition-colors duration-300 ${
                  visible && st.done ? 'bg-brand text-white' : 'bg-slate-200 text-slate-500'}`}>
                  {visible && st.done ? <Check className="h-3 w-3" aria-hidden /> : i + 1}
                </span>
                <span className="truncate text-xs font-semibold text-ink">{s.label}</span>
              </div>
              <p className="mt-0.5 text-[11px] leading-snug text-slate-500">{s.detail}</p>
              {visible && st.llm === 'ok' && <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-brand"><Sparkles className="h-3 w-3" aria-hidden />LLM</p>}
              {visible && st.llm === 'fallback' && <p className="mt-1 text-[11px] font-semibold text-amber-700">Fallback</p>}
              {visible && st.done && st.ms > 0 && <p className="text-[11px] text-slate-400 num">{st.ms < 1000 ? `${Math.round(st.ms)} ms` : `${(st.ms / 1000).toFixed(1)} s`}</p>}
            </li>
          );
        })}
      </ol>
    </section>
  );
};
