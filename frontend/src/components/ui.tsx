import React from 'react';
import { AlertTriangle, CheckCircle2, Clock, Cpu, Sparkles } from 'lucide-react';

export const inr = (v: number | string | null | undefined, digits = 0) => {
  const n = typeof v === 'string' ? Number(v.replace(/,/g, '')) : Number(v ?? 0);
  if (!Number.isFinite(n)) return '—';
  return `₹${n.toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
};

export const PageHeader: React.FC<{ title: string; subtitle?: React.ReactNode; actions?: React.ReactNode }> = ({ title, subtitle, actions }) => (
  <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
    <div>
      <h1 className="text-2xl font-bold tracking-tight text-ink">{title}</h1>
      {subtitle && <p className="mt-1 text-sm text-slate-600">{subtitle}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </div>
);

export const Kpi: React.FC<{ label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: 'default' | 'navy' | 'teal' | 'amber' | 'red'; icon?: React.ReactNode }> = ({ label, value, hint, tone = 'default', icon }) => {
  const tones = {
    default: 'bg-white border-line text-ink',
    navy: 'bg-navy-900 border-navy-900 text-white',
    teal: 'bg-brand border-brand text-white',
    amber: 'bg-amber-50 border-amber-200 text-amber-900',
    red: 'bg-red-50 border-red-200 text-red-900',
  } as const;
  const sub = tone === 'navy' || tone === 'teal' ? 'text-white/75' : 'text-slate-500';
  return (
    <div className={`rounded-card border p-4 shadow-card ${tones[tone]}`}>
      <div className="flex items-center justify-between">
        <p className={`text-xs font-semibold ${sub}`}>{label}</p>
        {icon}
      </div>
      <p className="mt-2 text-3xl font-bold tracking-tight num">{value}</p>
      {hint && <p className={`mt-1 text-xs ${sub}`}>{hint}</p>}
    </div>
  );
};

const TIER: Record<string, string> = { TIER_1_URGENT: 'Tier 1', TIER_2_PRIORITY: 'Tier 2', TIER_3_ROUTINE: 'Tier 3', TIER_3_STANDARD: 'Tier 3' };

export const RecommendationChip: React.FC<{ decision?: string | null; tier?: string | null }> = ({ decision, tier }) => {
  if (decision === 'FILE_STR') {
    const t = tier ? TIER[tier] ?? tier : null;
    const cls = tier === 'TIER_1_URGENT' ? 'chip-red' : tier === 'TIER_2_PRIORITY' ? 'chip-amber' : 'chip-blue';
    return <span className={cls}><AlertTriangle className="h-3 w-3" aria-hidden />File STR{t ? ` · ${t}` : ''}</span>;
  }
  if (decision === 'NO_FILE') return <span className="chip-green"><CheckCircle2 className="h-3 w-3" aria-hidden />Don't file</span>;
  return <span className="chip-slate">Pending</span>;
};

export const ConfidencePill: React.FC<{ confidence?: { score: number; label: string } | null }> = ({ confidence }) => {
  if (!confidence) return null;
  const cls = confidence.label === 'High' ? 'chip-teal' : confidence.label === 'Medium' ? 'chip-amber' : 'chip-red';
  return <span className={cls} title={`AI confidence ${Math.round(confidence.score * 100)}%`}>{confidence.label} confidence · {Math.round(confidence.score * 100)}%</span>;
};

export const daysUntil = (iso?: string | null) => {
  if (!iso) return null;
  const due = new Date(`${iso}T23:59:59`);
  return Math.ceil((due.getTime() - Date.now()) / 86400000);
};

export const FileByChip: React.FC<{ fileBy?: string | null; reviewed?: boolean }> = ({ fileBy, reviewed }) => {
  if (!fileBy) return null;
  const d = daysUntil(fileBy) ?? 0;
  const date = new Date(`${fileBy}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  if (reviewed) return <span className="chip-slate"><Clock className="h-3 w-3" aria-hidden />File by {date}</span>;
  const cls = d < 0 ? 'chip-red' : d <= 2 ? 'chip-amber' : 'chip-slate';
  const txt = d < 0 ? `Overdue · was due ${date}` : d === 0 ? 'Due today' : `File by ${date} · ${d}d left`;
  return <span className={cls}><Clock className="h-3 w-3" aria-hidden />{txt}</span>;
};

/** Shows who produced a piece of content: the LLM, an ML/rule agent, or the built-in fallback. */
export const SourceTag: React.FC<{ generatedBy?: string | null }> = ({ generatedBy }) => {
  if (!generatedBy) return null;
  if (generatedBy.startsWith('llm:')) {
    const model = generatedBy.split(':').slice(2).join(':') || generatedBy.slice(4);
    return <span className="chip-teal" title={generatedBy}><Sparkles className="h-3 w-3" aria-hidden />Written by AI · {model}</span>;
  }
  return <span className="chip-slate" title="No LLM was available, so the built-in deterministic logic wrote this."><Cpu className="h-3 w-3" aria-hidden />Built-in logic</span>;
};

export const Empty: React.FC<{ title: string; children?: React.ReactNode; action?: React.ReactNode }> = ({ title, children, action }) => (
  <div className="card card-pad text-center">
    <p className="font-semibold text-ink">{title}</p>
    {children && <div className="mx-auto mt-1 max-w-md text-sm text-slate-600">{children}</div>}
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const SkeletonRows: React.FC<{ rows?: number }> = ({ rows = 4 }) => (
  <div className="space-y-3" aria-busy="true" aria-label="Loading">
    {Array.from({ length: rows }).map((_, i) => <div key={i} className="skeleton h-16 w-full" />)}
  </div>
);

export const SectionTitle: React.FC<{ children: React.ReactNode; right?: React.ReactNode }> = ({ children, right }) => (
  <div className="mb-3 flex items-center justify-between gap-3">
    <h2 className="text-base font-semibold text-ink">{children}</h2>
    {right}
  </div>
);
