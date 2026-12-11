import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { apiClient } from '../api/client';
import { InvestigationCaseSummary } from '../types';
import { REVIEW_LABEL } from '../labels';
import { ConfidencePill, Empty, FileByChip, PageHeader, RecommendationChip, SkeletonRows } from '../components/ui';

type ReviewTab = 'pending' | 'done' | 'all';
type Filing = '' | 'FILE_STR' | 'NO_FILE';
const PAGE = 25;

export const CasesPage: React.FC = () => {
  const navigate = useNavigate();
  const [tab, setTab] = useState<ReviewTab>('pending');
  const [filing, setFiling] = useState<Filing>('');
  const [cases, setCases] = useState<InvestigationCaseSummary[] | null>(null);
  const [counts, setCounts] = useState<any>(null);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (offset = 0) => {
    try {
      const rows = await apiClient.getInvestigations({
        review: tab === 'all' ? undefined : tab,
        filing: filing || undefined,
        order: tab === 'done' ? 'newest' : 'urgency',
        limit: PAGE,
        offset,
      });
      setCases((prev) => (offset === 0 ? rows : [...(prev || []), ...rows]));
      setMore(rows.length === PAGE);
      setError(null);
    } catch (e: any) {
      setError(e.message);
      setCases((prev) => prev ?? []);
    }
  }, [tab, filing]);

  useEffect(() => { setCases(null); load(0); }, [load]);
  useEffect(() => { apiClient.getCaseCounts().then(setCounts).catch(() => undefined); }, [tab]);

  const tabs: Array<{ key: ReviewTab; label: string; count?: number }> = [
    { key: 'pending', label: 'Waiting for review', count: counts?.pending_review },
    { key: 'done', label: 'Reviewed', count: counts?.reviewed },
    { key: 'all', label: 'All', count: counts?.total },
  ];

  return (
    <div>
      <PageHeader
        title="Cases"
        subtitle="Every case here was investigated end-to-end by the AI agents. Your job: check the recommendation and approve or disagree."
        actions={cases && cases.length > 0 && tab === 'pending' && (
          <button className="btn-primary" onClick={() => navigate(`/cases/${cases[0].case_id}`)}>
            Start reviewing <ArrowRight className="h-4 w-4" aria-hidden />
          </button>
        )}
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1 rounded-xl bg-white p-1 ring-1 ring-line" role="tablist" aria-label="Review status">
          {tabs.map((t) => (
            <button key={t.key} role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)} className={`tab ${tab === t.key ? 'tab-active' : ''}`}>
              {t.label}{t.count != null && <span className="ml-1.5 num opacity-75">{t.count}</span>}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          Recommendation
          <select value={filing} onChange={(e) => setFiling(e.target.value as Filing)} className="rounded-lg border border-line bg-white px-3 py-2 text-sm">
            <option value="">All</option>
            <option value="FILE_STR">File STR</option>
            <option value="NO_FILE">Don't file</option>
          </select>
        </label>
      </div>

      {error && <p className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}

      {!cases ? <SkeletonRows rows={6} /> : cases.length === 0 ? (
        <Empty title={tab === 'pending' ? 'All caught up' : 'No cases here yet'}>
          {tab === 'pending' ? 'The AI keeps investigating new alerts in the background. Finished cases appear here.' : 'Try another tab or filter.'}
        </Empty>
      ) : (
        <div className="card overflow-hidden">
          <ul className="divide-y divide-line">
            {cases.map((c) => (
              <li key={c.case_id}>
                <Link to={`/cases/${c.case_id}`} className="flex flex-col gap-3 px-5 py-4 hover:bg-slate-50 md:flex-row md:items-center">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-ink">{c.subject_name || 'Unknown subject'}</p>
                      <span className="text-xs text-slate-400">{c.case_id}</span>
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-sm text-slate-600">{c.ai_briefing?.what_happened || c.headline}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 md:justify-end">
                    <RecommendationChip decision={c.filing_decision} tier={c.filing_tier} />
                    <ConfidencePill confidence={c.ai_briefing?.confidence} />
                    <FileByChip fileBy={c.file_by} reviewed={!!c.analyst_review} />
                    {c.analyst_review && (
                      <span className="chip-slate"><CheckCircle2 className="h-3 w-3" aria-hidden />{REVIEW_LABEL[c.analyst_review] ?? c.analyst_review}</span>
                    )}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
          {more && (
            <div className="border-t border-line p-3 text-center">
              <button className="btn-secondary" onClick={() => load(cases.length)}>Show more</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default CasesPage;
