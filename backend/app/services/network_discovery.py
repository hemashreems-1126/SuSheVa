"""
Modules D & H:
  - Circular Transaction Detection (time-ordered multi-cycle DFS with exact Decimal totals)
  - Hidden Network Discovery (connected components, communities, common intermediaries,
    hubs, and explicit Directly Observed vs. Algorithmically Inferred vs. Verification-Required tags)
"""
import datetime
from collections import defaultdict
from decimal import Decimal
from typing import Any, Dict, List, Optional, Set, Tuple

import networkx as nx
from sqlalchemy.orm import Session

from app.db.models import Account, Alert, Customer, Transaction
from app.services.money import ZERO, fmt_money, to_decimal


def detect_circular_flows(
    db: Session,
    account_id: Optional[str] = None,
    max_hops: int = 4,
    window_hours: int = 72,
    limit: int = 25,
) -> Dict[str, Any]:
    """
    Module D: Detect time-ordered circular fund movements across one account or the active ledger.
    A cycle is valid only if t_1 < t_2 < ... < t_k and (t_k - t_1) <= window_hours.
    """
    max_hops = max(2, min(max_hops, 5))
    window_delta = datetime.timedelta(hours=max(1, min(window_hours, 720)))

    # Build in-memory adjacency list sorted by timestamp for fast, bounded traversal
    txns = (
        db.query(Transaction)
        .filter(Transaction.sender_account_id != Transaction.receiver_account_id)
        .order_by(Transaction.timestamp.asc())
        .limit(8000)
        .all()
    )
    out_edges: Dict[str, List[Transaction]] = defaultdict(list)
    for t in txns:
        out_edges[t.sender_account_id].append(t)

    if account_id:
        seed_accounts = [account_id]
    else:
        # Focus on accounts with both incoming and outgoing transfers (necessary condition for a cycle)
        in_counts: Dict[str, int] = defaultdict(int)
        for t in txns:
            in_counts[t.receiver_account_id] += 1
        seed_accounts = [
            acc for acc, outs in out_edges.items() if outs and in_counts[acc] > 0
        ]
        seed_accounts.sort(key=lambda a: len(out_edges[a]) + in_counts[a], reverse=True)
        seed_accounts = seed_accounts[:150]

    seen_signatures: Set[Tuple[str, ...]] = set()
    cycles: List[Dict[str, Any]] = []

    for start_acc in seed_accounts:
        if len(cycles) >= limit:
            break
        for first in out_edges.get(start_acc, [])[:30]:
            if len(cycles) >= limit:
                break
            deadline = first.timestamp + window_delta
            stack: List[Tuple[str, datetime.datetime, List[Transaction]]] = [
                (first.receiver_account_id, first.timestamp, [first])
            ]
            steps = 0
            while stack and steps < 120 and len(cycles) < limit:
                steps += 1
                curr, t_prev, path = stack.pop()
                if len(path) >= max_hops:
                    continue
                for nxt in out_edges.get(curr, []):
                    if nxt.timestamp <= t_prev:
                        continue
                    if nxt.timestamp > deadline:
                        break  # sorted by timestamp asc
                    if nxt.receiver_account_id == start_acc:
                        full_path = path + [nxt]
                        sig = tuple(sorted(t.txn_id for t in full_path))
                        if sig not in seen_signatures:
                            seen_signatures.add(sig)
                            amounts = [to_decimal(t.amount) for t in full_path]
                            total_amt = sum(amounts, ZERO)
                            bottleneck = min(amounts)
                            duration_mins = round(
                                (full_path[-1].timestamp - full_path[0].timestamp).total_seconds() / 60.0, 1
                            )
                            accs = [full_path[0].sender_account_id] + [t.receiver_account_id for t in full_path]
                            cycles.append({
                                "cycle_id": f"CYC_{len(cycles) + 1:03d}",
                                "accounts_involved": accs,
                                "hop_count": len(full_path),
                                "transactions": [
                                    {
                                        "txn_id": t.txn_id,
                                        "sender_account_id": t.sender_account_id,
                                        "receiver_account_id": t.receiver_account_id,
                                        "amount": fmt_money(to_decimal(t.amount)),
                                        "timestamp": t.timestamp.isoformat(),
                                        "txn_type": t.txn_type,
                                    }
                                    for t in full_path
                                ],
                                "total_transaction_amount": fmt_money(total_amt),
                                "min_hop_amount": fmt_money(bottleneck),
                                "duration_minutes": duration_mins,
                                "duration_hours": round(duration_mins / 60.0, 2),
                                "started_at": full_path[0].timestamp.isoformat(),
                                "completed_at": full_path[-1].timestamp.isoformat(),
                                "explanation": (
                                    f"Funds left {start_acc} and returned via {len(full_path)} strictly chronological "
                                    f"transfers over {round(duration_mins / 60.0, 2)}h (minimum leg ₹{fmt_money(bottleneck)}, "
                                    f"combined leg turnover ₹{fmt_money(total_amt)})."
                                ),
                                "caution_note": (
                                    "Circular transfers are an analytical lead and do not automatically prove money "
                                    "laundering; verify refunds, treasury sweeps, or commercial settlements."
                                ),
                            })
                    elif nxt.receiver_account_id not in {t.sender_account_id for t in path} and len(path) + 1 < max_hops:
                        stack.append((nxt.receiver_account_id, nxt.timestamp, path + [nxt]))

    return {
        "scope_account": account_id,
        "parameters": {"max_hops": max_hops, "window_hours": window_hours},
        "total_cycles_detected": len(cycles),
        "cycles": cycles,
        "analytical_notice": (
            "Detected time-ordered cycles represent investigative leads requiring human review, "
            "not automatic classification as illicit laundering."
        ),
    }


def discover_hidden_networks(
    db: Session,
    min_component_size: int = 3,
    top_k: int = 12,
) -> Dict[str, Any]:
    """
    Module H: Hidden Network Discovery.
    Discovers connected components, modularity communities, common intermediary bridges,
    and high-connectivity hubs while explicitly distinguishing:
      - DIRECTLY_OBSERVED
      - ALGORITHMICALLY_INFERRED
      - REQUIRES_VERIFICATION
    """
    txns = db.query(Transaction).filter(Transaction.sender_account_id != Transaction.receiver_account_id).limit(10000).all()
    if not txns:
        return {
            "total_nodes": 0,
            "total_edges": 0,
            "connected_components": [],
            "communities": [],
            "common_intermediaries": [],
            "high_connectivity_hubs": [],
            "relationships": [],
        }

    dg = nx.DiGraph()
    ug = nx.Graph()
    for t in txns:
        amt = float(to_decimal(t.amount))
        s, r = t.sender_account_id, t.receiver_account_id
        if dg.has_edge(s, r):
            dg[s][r]["weight"] += amt
            dg[s][r]["count"] += 1
        else:
            dg.add_edge(s, r, weight=amt, count=1)
        if ug.has_edge(s, r):
            ug[s][r]["weight"] += amt
            ug[s][r]["count"] += 1
        else:
            ug.add_edge(s, r, weight=amt, count=1)

    # Account metadata lookup
    all_nodes = list(dg.nodes())
    acc_rows = db.query(Account).filter(Account.account_id.in_(all_nodes)).all()
    cust_ids = {a.customer_id for a in acc_rows}
    cust_map = {c.customer_id: c for c in db.query(Customer).filter(Customer.customer_id.in_(list(cust_ids))).all()}
    meta = {
        a.account_id: {
            "label": cust_map[a.customer_id].full_name if a.customer_id in cust_map else a.account_id,
            "risk_tier": cust_map[a.customer_id].risk_tier if a.customer_id in cust_map else "MEDIUM",
            "is_pep": bool(cust_map[a.customer_id].is_pep) if a.customer_id in cust_map else False,
            "is_sanctioned": bool(cust_map[a.customer_id].is_sanctioned) if a.customer_id in cust_map else False,
        }
        for a in acc_rows
    }

    alert_counts: Dict[str, int] = defaultdict(int)
    for (eid,) in db.query(Alert.entity_id).all():
        alert_counts[eid] += 1

    # 1. Connected Components
    components_raw = sorted(nx.connected_components(ug), key=len, reverse=True)
    connected_components = []
    for idx, comp in enumerate(components_raw[:top_k], start=1):
        if len(comp) < min_component_size:
            continue
        sub = dg.subgraph(comp)
        vol = sum((to_decimal(d["weight"]) for _, _, d in sub.edges(data=True)), ZERO)
        alerted = sum(1 for n in comp if alert_counts[n] > 0)
        connected_components.append({
            "component_id": f"COMP_{idx:02d}",
            "node_count": len(comp),
            "edge_count": sub.number_of_edges(),
            "total_volume": fmt_money(vol),
            "alerted_accounts_count": alerted,
            "sample_accounts": sorted(comp)[:8],
            "relationship_class": "DIRECTLY_OBSERVED",
        })

    # 2. Community Detection (greedy modularity on top 300 highest-degree nodes to stay fast)
    top_nodes_for_comm = [n for n, _ in sorted(ug.degree(), key=lambda x: x[1], reverse=True)[:300]]
    sub_ug = ug.subgraph(top_nodes_for_comm)
    communities = []
    if sub_ug.number_of_edges() > 0:
        try:
            comms = list(nx.algorithms.community.greedy_modularity_communities(sub_ug))
            for idx, comm in enumerate(sorted(comms, key=len, reverse=True)[:8], start=1):
                if len(comm) < 3:
                    continue
                sub = dg.subgraph(comm)
                vol = sum((to_decimal(d["weight"]) for _, _, d in sub.edges(data=True)), ZERO)
                communities.append({
                    "community_id": f"CLUSTER_{idx:02d}",
                    "member_count": len(comm),
                    "internal_edges": sub.number_of_edges(),
                    "internal_volume": fmt_money(vol),
                    "alerted_members": sum(1 for n in comm if alert_counts[n] > 0),
                    "sample_members": sorted(comm)[:6],
                    "relationship_class": "ALGORITHMICALLY_INFERRED",
                    "explanation": "Dense transaction cluster identified by modularity optimization; requires human review.",
                })
        except Exception:
            pass

    # 3. Common Intermediaries (accounts with both >=2 distinct senders and >=2 distinct receivers)
    intermediaries = []
    for n in dg.nodes():
        preds = list(dg.predecessors(n))
        succs = list(dg.successors(n))
        if len(preds) >= 2 and len(succs) >= 2:
            in_vol = sum((to_decimal(dg[p][n]["weight"]) for p in preds), ZERO)
            out_vol = sum((to_decimal(dg[n][s]["weight"]) for s in succs), ZERO)
            ratio = float(out_vol / in_vol) if in_vol > ZERO else 0.0
            intermediaries.append({
                "account_id": n,
                "label": meta.get(n, {}).get("label", n),
                "risk_tier": meta.get(n, {}).get("risk_tier", "MEDIUM"),
                "distinct_senders": len(preds),
                "distinct_receivers": len(succs),
                "inbound_volume": fmt_money(in_vol),
                "outbound_volume": fmt_money(out_vol),
                "pass_through_ratio": round(ratio, 3),
                "alert_count": alert_counts[n],
                "relationship_class": "REQUIRES_VERIFICATION" if alert_counts[n] == 0 else "ALGORITHMICALLY_INFERRED",
                "explanation": f"Bridges {len(preds)} distinct senders to {len(succs)} receivers (pass-through ratio {ratio:.2f}).",
            })
    intermediaries.sort(key=lambda x: (x["alert_count"], x["distinct_senders"] + x["distinct_receivers"]), reverse=True)

    # 4. High-Connectivity Hubs (Degree & Approximate Betweenness Centrality)
    deg_cent = nx.degree_centrality(dg)
    btw_cent = nx.betweenness_centrality(dg, k=min(80, dg.number_of_nodes()), seed=42) if dg.number_of_nodes() > 2 else {}
    hubs = []
    for n, dc in sorted(deg_cent.items(), key=lambda kv: kv[1], reverse=True)[:top_k]:
        hubs.append({
            "account_id": n,
            "label": meta.get(n, {}).get("label", n),
            "risk_tier": meta.get(n, {}).get("risk_tier", "MEDIUM"),
            "in_degree": dg.in_degree(n),
            "out_degree": dg.out_degree(n),
            "degree_centrality": round(dc, 4),
            "betweenness_centrality": round(btw_cent.get(n, 0.0), 4),
            "alert_count": alert_counts[n],
            "relationship_class": "DIRECTLY_OBSERVED",
        })

    # 5. Summary of explicitly categorized relationships
    relationships = []
    for item in intermediaries[:6]:
        relationships.append({
            "entity": item["account_id"],
            "label": item["label"],
            "relationship_class": item["relationship_class"],
            "summary": item["explanation"],
        })
    for c in communities[:4]:
        relationships.append({
            "entity": c["community_id"],
            "label": f"{c['member_count']} accounts",
            "relationship_class": "ALGORITHMICALLY_INFERRED",
            "summary": c["explanation"],
        })

    return {
        "total_nodes": dg.number_of_nodes(),
        "total_edges": dg.number_of_edges(),
        "connected_components": connected_components,
        "communities": communities,
        "common_intermediaries": intermediaries[:top_k],
        "high_connectivity_hubs": hubs,
        "relationships": relationships,
        "classification_legend": {
            "DIRECTLY_OBSERVED": "Directly backed by ledger transfer rows.",
            "ALGORITHMICALLY_INFERRED": "Computed via graph clustering / bridge detection.",
            "REQUIRES_VERIFICATION": "Structural lead not yet verified by investigator review.",
        },
    }
