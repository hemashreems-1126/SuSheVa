import React, { useMemo, useState } from 'react';

interface GraphNode {
  id: string;
  label: string;
  customer_id: string;
  risk_tier: string;
  is_pep: boolean;
  is_sanctioned: boolean;
  is_target: boolean;
}
interface GraphEdge {
  source: string;
  target: string;
  amount: number;
  count: number;
  txn_type: string;
}

interface NetworkGraphViewProps {
  graphData: {
    nodes?: GraphNode[];
    edges?: GraphEdge[];
    total_counterparties?: number;
    high_risk_connections_count?: number;
    shortest_path_to_watchlist?: string;
    has_cycles?: boolean;
    display_note?: string;
  };
}

const W = 900;
const H = 500;
const CX = W / 2;
const CY = H / 2;
const inr = (x: number) => `₹${Math.round(x).toLocaleString('en-IN')}`;

/**
 * Radial money-flow diagram: subject in teal, high-risk accounts in red, PEPs in amber.
 */
export const NetworkGraphView: React.FC<NetworkGraphViewProps> = ({ graphData }) => {
  const nodes = graphData.nodes || [];
  const edges = graphData.edges || [];
  const [hover, setHover] = useState<string | null>(null);

  const layout = useMemo(() => {
    const target = nodes.find((n) => n.is_target) ?? nodes[0];
    if (!target) return null;
    const touches = (e: GraphEdge, id: string) => e.source === id || e.target === id;
    const directIds = new Set(
      edges.filter((e) => touches(e, target.id)).map((e) => (e.source === target.id ? e.target : e.source)),
    );
    const direct = nodes.filter((n) => directIds.has(n.id));
    const outer = nodes.filter((n) => n.id !== target.id && !directIds.has(n.id));

    const pos: Record<string, { x: number; y: number; angle: number }> = {
      [target.id]: { x: CX, y: CY, angle: 0 },
    };
    const r1 = Math.min(W, H) * 0.27;
    const r2 = Math.min(W, H) * 0.44;
    direct.forEach((n, i) => {
      const a = (2 * Math.PI * i) / Math.max(1, direct.length) - Math.PI / 2;
      pos[n.id] = { x: CX + r1 * Math.cos(a) * 1.42, y: CY + r1 * Math.sin(a), angle: a };
    });

    const byParent: Record<string, GraphNode[]> = {};
    outer.forEach((n) => {
      const parent = edges.find((e) => touches(e, n.id) && (directIds.has(e.source) || directIds.has(e.target)));
      const pid = parent ? (directIds.has(parent.source) ? parent.source : parent.target) : '__none__';
      (byParent[pid] ??= []).push(n);
    });
    Object.entries(byParent).forEach(([pid, kids]) => {
      const base = pos[pid]?.angle ?? 0;
      kids.forEach((n, k) => {
        const a = base + (k - (kids.length - 1) / 2) * 0.16;
        pos[n.id] = { x: CX + r2 * Math.cos(a) * 1.42, y: CY + r2 * Math.sin(a), angle: a };
      });
    });

    const maxAmt = Math.max(1, ...edges.map((e) => e.amount));
    const nodeById = Object.fromEntries(nodes.map((n) => [n.id, n]));
    return { target, pos, maxAmt, nodeById };
  }, [nodes, edges]);

  if (!layout) {
    return (
      <div className="p-6 text-center font-mono text-xs border-2 border-dashed border-black rounded-2xl bg-white">
        NO NETWORK GRAPH DATA AVAILABLE FOR THIS ACCOUNT.
      </div>
    );
  }

  const { target, pos, maxAmt, nodeById } = layout;
  const active = (e: GraphEdge) => !hover || e.source === hover || e.target === hover;

  const focusedNode = hover ? nodeById[hover] : null;
  const focusedIn = focusedNode
    ? edges.filter((e) => e.target === focusedNode.id).reduce((s, e) => s + e.amount, 0)
    : 0;
  const focusedOut = focusedNode
    ? edges.filter((e) => e.source === focusedNode.id).reduce((s, e) => s + e.amount, 0)
    : 0;

  return (
    <div className="space-y-3">
      {/* Metrics Pills */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
        <div className="px-4 py-2.5 rounded-2xl border-2 border-black bg-white">
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider">2-hop accounts</div>
          <div className="text-xl font-bold font-mono tabular-nums mt-0.5">
            {graphData.total_counterparties ?? Math.max(0, nodes.length - 1)}
          </div>
        </div>
        <div className="px-4 py-2.5 rounded-2xl border-2 border-black bg-white">
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider">High-risk links</div>
          <div className="text-xl font-bold font-mono tabular-nums mt-0.5">
            {graphData.high_risk_connections_count ?? 0}
          </div>
        </div>
        <div className="px-4 py-2.5 rounded-2xl border-2 border-black bg-white">
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider">Round trip</div>
          <div className="text-sm font-mono font-bold uppercase mt-1.5">
            {graphData.has_cycles ? '[!] DETECTED' : 'NONE'}
          </div>
        </div>
        <div className="px-4 py-2.5 rounded-2xl border-2 border-black bg-white min-w-0">
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider">Watchlist path</div>
          <div className="text-xs font-mono font-bold truncate mt-1.5" title={graphData.shortest_path_to_watchlist}>
            {graphData.shortest_path_to_watchlist ?? 'NO CONNECTION'}
          </div>
        </div>
      </div>

      {/* Pure B&W Curved SVG Frame */}
      <div className="border-2 border-black rounded-3xl bg-white overflow-hidden">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full h-auto block"
          role="img"
          aria-label="Money-flow network around the investigated account"
        >
          <defs>
            <marker
              id="bw-arrow"
              viewBox="0 0 10 10"
              refX="10"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              markerUnits="userSpaceOnUse"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#1B3F70" />
            </marker>
          </defs>

          <ellipse
            cx={CX}
            cy={CY}
            rx={Math.min(W, H) * 0.27 * 1.42}
            ry={Math.min(W, H) * 0.27}
            fill="none"
            stroke="#94A3B8"
            strokeOpacity={0.35}
            strokeDasharray="4 4"
          />
          <ellipse
            cx={CX}
            cy={CY}
            rx={Math.min(W, H) * 0.44 * 1.42}
            ry={Math.min(W, H) * 0.44}
            fill="none"
            stroke="#94A3B8"
            strokeOpacity={0.35}
            strokeDasharray="4 4"
          />

          {edges.map((e, i) => {
            const a = pos[e.source];
            const b = pos[e.target];
            if (!a || !b) return null;
            const width = 1 + 3.4 * Math.sqrt(e.amount / maxAmt);
            const isTargetEdge = e.source === target.id || e.target === target.id;
            const isHighlighted = active(e);
            return (
              <line
                key={i}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke={isTargetEdge ? '#0F766E' : '#1B3F70'}
                strokeWidth={width}
                strokeLinecap="round"
                strokeDasharray={isTargetEdge ? undefined : '4 4'}
                strokeOpacity={isHighlighted ? (isTargetEdge ? 0.9 : 0.45) : 0.08}
                markerEnd="url(#bw-arrow)"
              >
                <title>{`${e.source} → ${e.target}: ${inr(e.amount)} (${e.count} txn)`}</title>
              </line>
            );
          })}

          {nodes.map((n) => {
            const p = pos[n.id];
            if (!p) return null;
            const isConnected =
              !hover ||
              hover === n.id ||
              edges.some(
                (e) =>
                  (e.source === hover && e.target === n.id) || (e.target === hover && e.source === n.id),
              );
            const isHighRisk = n.is_sanctioned || n.risk_tier === 'HIGH';

            return (
              <g
                key={n.id}
                onMouseEnter={() => setHover(n.id)}
                onMouseLeave={() => setHover(null)}
                className="cursor-pointer"
                opacity={isConnected ? 1 : 0.18}
              >
                {n.is_target ? (
                  <>
                    <circle cx={p.x} cy={p.y} r={18} fill="#E7F5F3" stroke="#0F766E" strokeWidth={2.5} />
                    <circle cx={p.x} cy={p.y} r={11} fill="#0F766E" />
                  </>
                ) : isHighRisk ? (
                  <>
                    <circle cx={p.x} cy={p.y} r={9.5} fill="#DC2626" stroke="#FFFFFF" strokeWidth={2} />
                    <circle cx={p.x} cy={p.y} r={3} fill="#FFFFFF" />
                  </>
                ) : n.is_pep ? (
                  <>
                    <circle cx={p.x} cy={p.y} r={9} fill="#FEF3C7" stroke="#D97706" strokeWidth={2.5} strokeDasharray="3 2" />
                    <circle cx={p.x} cy={p.y} r={3.5} fill="#D97706" />
                  </>
                ) : (
                  <circle cx={p.x} cy={p.y} r={7.5} fill="#FFFFFF" stroke="#1B3F70" strokeWidth={2} />
                )}

                {(n.is_target || hover === n.id) && (
                  <text
                    x={p.x}
                    y={p.y - (n.is_target ? 23 : 15)}
                    textAnchor="middle"
                    fontSize={n.is_target ? 12 : 11}
                    fontFamily="Inter, sans-serif"
                    fill="#0F172A"
                    fontWeight={700}
                  >
                    {n.is_target ? `${n.label} (SUBJECT)` : `${n.label} · ${n.id}`}
                  </text>
                )}
                <title>{`${n.label} (${n.id}) · Risk: ${n.risk_tier}${n.is_pep ? ' · PEP' : ''}${n.is_sanctioned ? ' · SANCTIONED' : ''}`}</title>
              </g>
            );
          })}
        </svg>

        {/* Legend / Hovered Inspector Bar */}
        <div className="px-4 py-2.5 border-t-2 border-black bg-white font-mono text-[11px] flex flex-wrap items-center justify-between gap-2">
          {focusedNode ? (
            <div className="flex flex-wrap items-center gap-2 font-bold">
              <span className="bg-black text-white px-3 py-0.5 rounded-full">{focusedNode.label}</span>
              <span className="border border-black px-2.5 py-0.5 rounded-full">{focusedNode.id}</span>
              <span>RISK:{focusedNode.risk_tier}</span>
              {focusedNode.is_pep && <span className="border border-black px-2 py-0.5 rounded-full">PEP</span>}
              {focusedNode.is_sanctioned && (
                <span className="chip-red">Sanctioned</span>
              )}
              <span className="num">In {inr(focusedIn)}</span>
              <span className="num">Out {inr(focusedOut)}</span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5 font-semibold"><span className="h-3 w-3 rounded-full bg-brand" />Subject</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-full border-2 border-navy-700 bg-white" />Counterparty</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-full bg-red-600" />High risk / sanctioned</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-full border-2 border-dashed border-amber-600 bg-amber-100" />PEP</span>
              <span className="text-slate-500">Hover a circle to see money in and out</span>
            </div>
          )}
          {graphData.display_note && <span className="text-[10px]">{graphData.display_note}</span>}
        </div>
      </div>
    </div>
  );
};
