import React from 'react';
import { TIER_SHORT } from '../labels';

/** Pure B&W rounded neo-brutalist pill badge. */
export const FilingBadge: React.FC<{ decision?: string | null; tier?: string | null }> = ({ decision, tier }) => {
  if (decision === 'FILE_STR') {
    return (
      <span className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full border-2 border-black bg-black text-white font-mono text-[11px] font-bold uppercase whitespace-nowrap">
        <span className="h-2 w-2 rounded-full bg-white inline-block" />
        FILE STR{tier ? ` · ${TIER_SHORT[tier] ?? tier}` : ''}
      </span>
    );
  }
  if (decision === 'NO_FILE') {
    return (
      <span className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full border-2 border-black bg-white text-black font-mono text-[11px] font-bold uppercase whitespace-nowrap">
        <span className="h-2 w-2 rounded-full border-2 border-black bg-white inline-block" />
        NO STR · MEMO
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-3 py-0.5 rounded-full border-2 border-dashed border-black bg-white text-black font-mono text-[11px] font-bold uppercase whitespace-nowrap">
      PENDING
    </span>
  );
};
