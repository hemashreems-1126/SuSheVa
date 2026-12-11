import React from 'react';
import { RiskBand } from '../types';

interface RiskBadgeProps {
  band: RiskBand | string;
  score?: number;
  size?: 'sm' | 'md' | 'lg';
}

const BAND_CONFIG: Record<string, { classes: string; dot: string }> = {
  CRITICAL: { classes: 'bg-black text-white border-2 border-black', dot: 'bg-white' },
  HIGH: { classes: 'bg-white text-black border-2 border-black shadow-[2px_2px_0px_#000]', dot: 'bg-black' },
  MEDIUM: { classes: 'bg-white text-black border-2 border-dashed border-black', dot: 'border-2 border-black bg-white' },
  LOW: { classes: 'bg-white text-black border border-black', dot: 'border border-black bg-white' },
};

export const RiskBadge: React.FC<RiskBadgeProps> = ({ band, score, size = 'md' }) => {
  const normalized = (band || 'LOW').toUpperCase();
  const cfg = BAND_CONFIG[normalized] || { classes: 'bg-white text-black border border-black', dot: 'bg-black' };

  const sizeClasses = {
    sm: 'text-[11px] px-2.5 py-0.5',
    md: 'text-xs px-3 py-0.5',
    lg: 'text-xs px-3.5 py-1',
  }[size];

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full font-mono tabular-nums font-bold uppercase whitespace-nowrap ${cfg.classes} ${sizeClasses}`}
    >
      <span className={`h-2 w-2 rounded-full inline-block ${cfg.dot}`} aria-hidden="true" />
      <span>{normalized}</span>
      {score !== undefined && <span>({score.toFixed(1)})</span>}
    </span>
  );
};
