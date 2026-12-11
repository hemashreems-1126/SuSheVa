import React from 'react';
import { DecisionPolicy } from '../types';

interface DecisionBadgeProps {
  decision: DecisionPolicy | string;
  size?: 'sm' | 'md' | 'lg';
}

const CONFIG: Record<string, { style: string; label: string }> = {
  ALLOW: {
    style: 'bg-white text-black border-2 border-black',
    label: 'ALLOW',
  },
  REVIEW: {
    style: 'bg-white text-black border-2 border-dashed border-black',
    label: 'MANUAL REVIEW',
  },
  BLOCK: {
    style: 'bg-black text-white border-2 border-black',
    label: 'BLOCK / FREEZE',
  },
};

export const DecisionBadge: React.FC<DecisionBadgeProps> = ({ decision, size = 'md' }) => {
  const normalized = (decision || 'ALLOW').toUpperCase();
  const entry = CONFIG[normalized] || {
    style: 'bg-white text-black border-2 border-black',
    label: normalized,
  };

  const sizeClasses = {
    sm: 'text-[11px] px-3 py-0.5',
    md: 'text-xs px-3.5 py-1',
    lg: 'text-xs px-4 py-1.5',
  }[size];

  return (
    <span className={`inline-flex items-center rounded-full font-mono font-bold uppercase ${entry.style} ${sizeClasses}`}>
      {entry.label}
    </span>
  );
};
