// Plain-English labels shown to analysts instead of internal codes.

export const ALERT_TYPE_LABEL: Record<string, string> = {
  UPI_MULE_CHAIN: 'UPI mule pattern',
  STRUCTURING: 'Cash just under ₹50,000',
  MULE_ACCOUNT: 'Pass-through mule account',
  LAYERING: 'Layering chain',
  VELOCITY_ABUSE: 'Rapid repeated payments',
  FAN_IN_AGGREGATION: 'Many payers into one account',
  FAN_OUT_DISPERSION: 'One account paying many',
  CYCLE_TOPOLOGY: 'Money going round in a loop',
  ISOLATION_FOREST: 'Unusual transaction (ML)',
};

export const alertTypeLabel = (t?: string | null) =>
  t ? ALERT_TYPE_LABEL[t] ?? t.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : '—';

export const TIER_LABEL: Record<string, string> = {
  TIER_1_URGENT: 'Tier 1 · Urgent',
  TIER_2_PRIORITY: 'Tier 2 · Priority',
  TIER_3_ROUTINE: 'Tier 3 · Routine',
};

export const TIER_SHORT: Record<string, string> = {
  TIER_1_URGENT: 'Tier 1',
  TIER_2_PRIORITY: 'Tier 2',
  TIER_3_ROUTINE: 'Tier 3',
};

export const REVIEW_LABEL: Record<string, string> = {
  AGREE: 'Approved',
  DISAGREE: 'Disagreed',
  OVERRIDE: 'Decision changed',
};

export const AUDIT_ACTOR_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'SupervisorAgent', label: 'Supervisor' },
  { value: 'InvestigationPlanner', label: 'Investigation planner' },
  { value: 'HypothesisGenerationAgent', label: 'Hypothesis generator' },
  { value: 'EvidenceRetrievalAgent', label: 'Evidence retrieval' },
  { value: 'GraphRelationshipAgent', label: 'Graph relationship' },
  { value: 'BehaviorAnalysisAgent', label: 'Behavior baseline' },
  { value: 'DocumentAnalysisAgent', label: 'KYC document parser' },
  { value: 'ExternalIntelligenceAgent', label: 'Watchlist screening' },
  { value: 'CaseAssemblyAgent', label: 'Case assembly' },
  { value: 'AnalysisReasoningAgent', label: 'Preliminary synthesis' },
  { value: 'RiskAssignmentAgent', label: 'Risk scoring' },
  { value: 'FilingDecisionAgent', label: 'Filing decision' },
  { value: 'ReportDraftingAgent', label: 'Report drafter' },
  { value: 'FactCheckerAgent', label: 'Fact checker' },
  { value: 'AuditingAgent', label: 'Audit logger' },
  { value: 'ComplianceOfficer', label: 'Compliance officer (human)' },
];

/** Sort key so the most urgent cases come first: Tier 1, 2, 3, then "don't file". */
export const urgencyRank = (decision?: string | null, tier?: string | null) =>
  decision === 'FILE_STR'
    ? ({ TIER_1_URGENT: 0, TIER_2_PRIORITY: 1, TIER_3_ROUTINE: 2 } as Record<string, number>)[tier ?? ''] ?? 2
    : 3;

const PLANNER_KEY = 'sentinelgraph.plannerMode';
export const getPlannerMode = (): 'static' | 'adaptive' => {
  try {
    return localStorage.getItem(PLANNER_KEY) === 'adaptive' ? 'adaptive' : 'static';
  } catch {
    return 'static';
  }
};
export const setPlannerMode = (mode: 'static' | 'adaptive') => {
  try {
    localStorage.setItem(PLANNER_KEY, mode);
  } catch {
    /* storage unavailable — the default plan is used */
  }
};

/** Review queue order used everywhere: unreviewed first, then most urgent, then newest. */
export const byReviewOrder = <
  T extends {
    analyst_review?: string | null;
    filing_decision?: string | null;
    filing_tier?: string | null;
    created_at: string;
  },
>(
  a: T,
  b: T,
) =>
  (a.analyst_review ? 1 : 0) - (b.analyst_review ? 1 : 0) ||
  urgencyRank(a.filing_decision, a.filing_tier) - urgencyRank(b.filing_decision, b.filing_tier) ||
  new Date(b.created_at).getTime() - new Date(a.created_at).getTime();

export const formatDateTime = (iso?: string | null) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
};
