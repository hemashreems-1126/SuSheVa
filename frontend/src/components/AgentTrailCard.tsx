import React, { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { AgentStep } from '../types';

interface AgentTrailCardProps {
  step: AgentStep;
  stepIndex: number;
}

export const AgentTrailCard: React.FC<AgentTrailCardProps> = ({ step, stepIndex }) => {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="border-b-2 border-black last:border-b-0 bg-white">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="w-full text-left px-5 py-3.5 flex items-start justify-between gap-4 hover:bg-black hover:text-white transition-colors group"
        aria-expanded={expanded}
      >
        <div className="flex items-start gap-3 min-w-0">
          <span className="mt-0.5 h-6 w-6 rounded-full border-2 border-current flex items-center justify-center shrink-0">
            {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </span>
          <span className="font-mono text-xs font-bold tabular-nums px-2 py-0.5 rounded-full border border-current shrink-0 mt-0.5">
            {String(stepIndex + 1).padStart(2, '0')}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display text-sm font-bold">{step.agent_name}</span>
              <span className="text-[10px] font-mono font-bold uppercase px-2.5 py-0.5 rounded-full border border-current">
                {step.action}
              </span>
            </div>
            <p className="text-xs mt-1 leading-relaxed">{step.summary}</p>
          </div>
        </div>

        <div className="shrink-0 pt-0.5">
          <span className="text-xs font-mono font-bold tabular-nums px-2.5 py-0.5 rounded-full border border-current">
            {step.duration_ms} ms
          </span>
        </div>
      </button>

      {expanded && (
        <div className="px-5 pb-4 pl-14 bg-white border-t-2 border-dashed border-black">
          <div className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
            <span>TIMESTAMP: {step.timestamp}</span>
            <span className="px-2.5 py-0.5 rounded-full border border-black font-bold">
              STATUS: {step.status}
            </span>
          </div>
          <pre className="p-4 bg-white border-2 border-black rounded-2xl overflow-x-auto text-[11px] font-mono text-black leading-relaxed">
            {JSON.stringify(step.details, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
};
