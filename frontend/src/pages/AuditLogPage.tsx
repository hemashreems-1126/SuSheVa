import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, RefreshCw, ChevronDown, ChevronRight } from 'lucide-react';
import { apiClient } from '../api/client';
import { AuditLogRow } from '../types';
import { AUDIT_ACTOR_OPTIONS, formatDateTime } from '../labels';

interface ChainResult {
  valid: boolean;
  entries: number;
  reason?: string;
  unavailable?: boolean;
}

export const AuditLogPage: React.FC = () => {
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [actorFilter, setActorFilter] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [verifyingCase, setVerifyingCase] = useState<string | null>(null);
  const [verifiedChains, setVerifiedChains] = useState<Record<string, ChainResult>>({});

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiClient.getAuditLogs({
        actor: actorFilter || undefined,
        action_type: actionFilter || undefined,
        limit: 200,
      });
      setLogs(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [actorFilter, actionFilter]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  const verifyCase = async (caseId: string) => {
    setVerifyingCase(caseId);
    try {
      const res = await apiClient.verifyAuditChain(caseId);
      setVerifiedChains((prev) => ({ ...prev, [caseId]: res }));
    } catch (err) {
      setVerifiedChains((prev) => ({
        ...prev,
        [caseId]: { valid: false, entries: 0, reason: err instanceof Error ? err.message : String(err) },
      }));
    } finally {
      setVerifyingCase(null);
    }
  };

  const q = searchQuery.trim().toLowerCase();
  const filteredLogs = logs.filter(
    (l) =>
      !q ||
      (l.case_id && l.case_id.toLowerCase().includes(q)) ||
      (l.alert_id && l.alert_id.toLowerCase().includes(q)) ||
      l.actor.toLowerCase().includes(q) ||
      l.action_type.toLowerCase().includes(q) ||
      l.description.toLowerCase().includes(q) ||
      l.verification_hash.toLowerCase().includes(q),
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b-2 border-dashed border-black">
        <div>
          <span className="inline-block font-mono text-[10px] font-bold uppercase tracking-widest px-3 py-0.5 rounded-full border-2 border-black bg-white mb-1.5">
            SUSHEVA BANK · IMMUTABLE LEDGER
          </span>
          <h1 className="font-display text-2xl font-bold uppercase tracking-tight">Audit trail</h1>
          <p className="font-mono text-xs mt-1">
            SHA-256 HASH-CHAINED LOG OF AGENT STEPS &amp; OFFICER DECISIONS
          </p>
        </div>

        <button
          type="button"
          onClick={fetchLogs}
          disabled={loading}
          className="self-start sm:self-auto px-4 py-2 bg-white text-black font-mono text-xs font-bold uppercase brutal-btn hover:bg-black hover:text-white inline-flex items-center gap-1.5"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="px-5 py-3 rounded-full border-2 border-black bg-black text-white font-mono text-xs flex items-center justify-between gap-3">
          <span>[ERROR] Could not load audit records: {error}</span>
          <button
            type="button"
            onClick={fetchLogs}
            className="px-3.5 py-1 rounded-full border border-white bg-white text-black font-bold uppercase"
          >
            Retry
          </button>
        </div>
      )}

      {/* Pill Filter Bar */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="flex-1 min-w-[240px] relative">
          <Search className="h-4 w-4 text-black absolute left-4 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Filter by case ID, actor, action, description, or SHA-256 hash…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 rounded-full bg-white border-2 border-black font-mono text-xs text-black focus:outline-none focus:shadow-brutal-sm"
          />
        </div>

        <select
          aria-label="Filter by actor"
          value={actorFilter}
          onChange={(e) => setActorFilter(e.target.value)}
          className="px-4 py-2.5 rounded-full bg-white border-2 border-black font-mono text-xs font-bold uppercase text-black focus:outline-none focus:shadow-brutal-sm"
        >
          <option value="">All actors</option>
          {AUDIT_ACTOR_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <select aria-label="Filter by action type" value={actionFilter} onChange={(e) => setActionFilter(e.target.value)} className="px-4 py-2.5 rounded-full bg-white border-2 border-black font-mono text-xs font-bold uppercase">
          <option value="">All actions</option>
          {[...new Set(logs.map((l) => l.action_type))].sort().map((action) => <option key={action} value={action}>{action.replace(/_/g, ' ')}</option>)}
        </select>
      </div>

      {/* Logs Table */}
      <div className="brutal-card overflow-hidden">
        {loading ? (
          <div className="p-10 text-center font-mono text-xs">LOADING AUDIT RECORDS…</div>
        ) : filteredLogs.length === 0 ? (
          <div className="p-10 text-center font-mono text-xs">NO AUDIT RECORDS MATCH THE ACTIVE FILTER.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b-2 border-black bg-black text-white font-mono uppercase tracking-wider text-[11px]">
                  <th className="py-3 pl-4 pr-2 w-8" />
                  <th className="py-3 px-3 font-bold">Case</th>
                  <th className="py-3 px-3 font-bold">Actor</th>
                  <th className="py-3 px-3 font-bold">Action</th>
                  <th className="py-3 px-3 font-bold">Summary</th>
                  <th className="py-3 px-3 font-bold text-right">Duration</th>
                  <th className="py-3 px-3 font-bold">SHA-256</th>
                  <th className="py-3 px-4 font-bold text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y-2 divide-black">
                {filteredLogs.map((l) => {
                  const isExpanded = expandedId === l.id;
                  const chainStatus = l.case_id ? verifiedChains[l.case_id] : undefined;
                  return (
                    <React.Fragment key={l.id}>
                      <tr className="bg-white hover:bg-black/5 transition-colors">
                        <td className="py-3 pl-4 pr-1">
                          <button
                            type="button"
                            onClick={() => setExpandedId(isExpanded ? null : l.id)}
                            className="h-6 w-6 rounded-full border border-black flex items-center justify-center hover:bg-black hover:text-white"
                            aria-label={isExpanded ? 'Collapse entry details' : 'Expand entry details'}
                          >
                            {isExpanded ? (
                              <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          {l.case_id ? (
                            <div className="flex items-center gap-2">
                              <Link to={`/investigations/${l.case_id}`} className="font-mono font-bold underline">
                                {l.case_id}
                              </Link>
                              {chainStatus ? (
                                <span
                                  title={chainStatus.reason || `${chainStatus.entries} entries verified`}
                                  className={`font-mono text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full border border-black ${
                                  chainStatus.unavailable ? 'bg-white text-black border-dashed' : chainStatus.valid ? 'bg-white text-black' : 'bg-black text-white'
                                  }`}
                                >
                                  {chainStatus.unavailable ? '— UNVERIFIED OFFLINE' : chainStatus.valid ? '✓ INTACT' : '! BROKEN'}
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => verifyCase(l.case_id!)}
                                  disabled={verifyingCase === l.case_id}
                                  className="font-mono text-[10px] font-bold uppercase border border-black rounded-full px-2.5 py-0.5 hover:bg-black hover:text-white"
                                >
                                  {verifyingCase === l.case_id ? '…' : 'Verify'}
                                </button>
                              )}
                            </div>
                          ) : l.alert_id ? (
                            <Link to={`/alerts?search=${encodeURIComponent(l.alert_id)}`} className="font-mono font-bold underline">{l.alert_id}</Link>
                          ) : (
                            <span className="font-mono">—</span>
                          )}
                        </td>
                        <td className="py-3 px-3 font-bold whitespace-nowrap">{l.actor}</td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span className="px-2.5 py-0.5 rounded-full border border-black font-mono text-[10px] font-bold uppercase">
                            {l.action_type}
                          </span>
                        </td>
                        <td className="py-3 px-3 max-w-xs truncate" title={l.description}>
                          {l.description}
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums text-right whitespace-nowrap">
                          {l.execution_time_ms.toFixed(1)} ms
                        </td>
                        <td
                          className="py-3 px-3 font-mono text-[11px] max-w-[130px] truncate"
                          title={l.verification_hash}
                        >
                          {l.verification_hash}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-[11px] whitespace-nowrap">
                          {formatDateTime(l.timestamp)}
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-white">
                          <td colSpan={8} className="px-8 py-4 space-y-2.5 text-xs border-t border-dashed border-black">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 font-mono text-[11px]">
                              <div className="break-all">
                                <strong>HASH: </strong>
                                {l.verification_hash}
                              </div>
                              <div className="break-all">
                                <strong>PREV: </strong>
                                {l.prev_hash || 'GENESIS'}
                              </div>
                            </div>
                            {l.output_payload && (
                              <pre className="p-4 bg-white border-2 border-black rounded-2xl font-mono text-[11px] overflow-x-auto">
                                {JSON.stringify(l.output_payload, null, 2)}
                              </pre>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
