import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiClient, getAdminToken, setAdminToken, isOffline, subscribeOffline } from '../api/client';
import { getPlannerMode, setPlannerMode } from '../labels';

/** Administrative and demo controls, pure B&W rounded neo-brutalism. */
export const AdminPage: React.FC = () => {
  const navigate = useNavigate();
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [planner, setPlanner] = useState(getPlannerMode());
  const [token, setToken] = useState(getAdminToken());
  const [confirmReset, setConfirmReset] = useState(false);
  const [offline, setOffline] = useState(isOffline());

  useEffect(() => subscribeOffline(setOffline), []);

  const run = async (key: string, action: () => Promise<unknown>, done: string) => {
    setBusy(key);
    setStatus(null);
    try {
      const result = await action();
      const detail = result && typeof result === 'object'
        ? ('message' in result && typeof result.message === 'string' ? result.message : Array.isArray(result) ? `${result.length} records returned.` : '')
        : '';
      setStatus({ kind: 'ok', text: detail || done });
      setConfirmReset(false);
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="pb-4 border-b-2 border-dashed border-black">
        <span className="inline-block font-mono text-[10px] font-bold uppercase tracking-widest px-3 py-0.5 rounded-full border-2 border-black bg-white mb-1.5">
          SUSHEVA BANK · ENVIRONMENT CONTROLS
        </span>
        <h1 className="font-display text-2xl font-bold uppercase tracking-tight">Demo controls</h1>
        <p className="font-mono text-xs mt-1">
          DATASET REGENERATION, QUEUE RE-RANKING, AND INVESTIGATION PLANNER SELECTION
        </p>
      </div>

      {status && (
        <div
          className={`px-5 py-3 rounded-full border-2 border-black font-mono text-xs ${
            status.kind === 'ok' ? 'bg-white text-black shadow-brutal-sm' : 'bg-black text-white'
          }`}
        >
          <strong>[{status.kind === 'ok' ? 'OK' : 'FAILED'}]</strong> {status.text}
        </div>
      )}

      <div className="brutal-card divide-y-2 divide-black overflow-hidden">
        {/* Admin token */}
        <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 max-w-md">
            <h2 className="font-display text-sm font-bold uppercase">Admin token</h2>
            <p className="text-xs leading-relaxed">
              Required when <code className="font-mono font-bold">ADMIN_TOKEN</code> is configured on the backend to
              protect dataset resets and evaluations. Stored in <code className="font-mono">sessionStorage</code> for
              this tab only.
            </p>
          </div>
          <input
            type="password"
            value={token}
            placeholder="X-Admin-Token"
            autoComplete="off"
            onChange={(e) => {
              setToken(e.target.value);
              setAdminToken(e.target.value);
            }}
            className="px-4 py-2.5 rounded-full bg-white border-2 border-black font-mono text-xs text-black w-full sm:w-56 focus:outline-none focus:shadow-brutal-sm"
          />
        </div>

        {/* Investigation planner mode */}
        <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 max-w-md">
            <h2 className="font-display text-sm font-bold uppercase">Investigation planner</h2>
            <p className="text-xs leading-relaxed">
              Standard SOP checklist (deterministic, no LLM key needed) or adaptive planning when a Groq API key is
              configured. Saved in this browser.
            </p>
          </div>
          <select
            aria-label="Investigation planner mode"
            value={planner}
            onChange={(e) => {
              const m = e.target.value as 'static' | 'adaptive';
              setPlanner(m);
              setPlannerMode(m);
              setStatus({
                kind: 'ok',
                text: `Planner set to ${m === 'static' ? 'Standard checklist' : 'Adaptive (LLM)'}.`,
              });
            }}
            className="px-4 py-2.5 rounded-full bg-white border-2 border-black font-mono text-xs font-bold uppercase text-black w-full sm:w-56 focus:outline-none focus:shadow-brutal-sm"
          >
            <option value="static">Standard checklist</option>
            <option value="adaptive">Adaptive (LLM)</option>
          </select>
        </div>

        {/* Re-rank queue */}
        <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 max-w-md">
            <h2 className="font-display text-sm font-bold uppercase">Re-rank alert queue</h2>
            <p className="text-xs leading-relaxed">
              Re-computes triage priority ranks across pending alerts based on severity and customer risk tier.
            </p>
          </div>
          <button
            type="button"
            disabled={busy !== null || offline}
            onClick={() => run('rank', () => apiClient.prioritizeAlerts(100), 'Alert queue re-ranked.')}
            className="px-5 py-2 bg-white text-black font-mono text-xs font-bold uppercase brutal-btn hover:bg-black hover:text-white disabled:opacity-40 shrink-0"
          >
            {busy === 'rank' ? 'Ranking…' : 'Re-rank alerts'}
          </button>
        </div>

        {/* Evaluation shortcut */}
        <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 max-w-md">
            <h2 className="font-display text-sm font-bold uppercase">Held-out benchmark</h2>
            <p className="text-xs leading-relaxed">
              Inspect or re-run the staged detection, filing decision, and fact-check corruption evaluation.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/evaluation')}
            className="px-5 py-2 bg-white text-black font-mono text-xs font-bold uppercase brutal-btn hover:bg-black hover:text-white shrink-0"
          >
            Open evaluation
          </button>
        </div>

        {/* Destructive dataset reset with inline confirmation */}
        <div className="p-6 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1 max-w-md">
              <h2 className="font-display text-sm font-bold uppercase">Reset synthetic dataset</h2>
              <p className="text-xs leading-relaxed">
                Generates a fresh synthetic INR ledger and runs monitoring.{' '}
                <strong className="underline">
                  Permanently replaces all current alerts, cases, and audit logs.
                </strong>
              </p>
            </div>
            {!confirmReset && (
              <button
                type="button"
                disabled={busy !== null || offline}
                onClick={() => setConfirmReset(true)}
                className="px-5 py-2 bg-black text-white font-mono text-xs font-bold uppercase brutal-btn hover:bg-white hover:text-black disabled:opacity-40 shrink-0"
              >
                Reset dataset…
              </button>
            )}
          </div>

          {confirmReset && (
            <div className="px-5 py-3.5 rounded-2xl border-2 border-dashed border-black bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <span className="font-mono text-xs font-bold">
                CONFIRM: REPLACE ALL ALERTS, CASES, AND AUDIT LOGS?
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => setConfirmReset(false)}
                  className="px-4 py-1.5 bg-white text-black font-mono text-xs font-bold uppercase brutal-btn hover:bg-black hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy !== null || offline}
                  onClick={() =>
                    run(
                      'gen',
                      () => apiClient.generateSyntheticAlerts(200, 1500, 42),
                      'New synthetic dataset generated. Open Alerts to inspect.',
                    )
                  }
                  className="px-4 py-1.5 bg-black text-white font-mono text-xs font-bold uppercase brutal-btn hover:bg-white hover:text-black disabled:opacity-40"
                >
                  {busy === 'gen' ? 'Generating…' : 'Confirm reset'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
