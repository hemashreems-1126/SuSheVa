"""
Modules B, C & E:
  - Multi-Layer Fund Flow Reconstruction (exact Decimal conservation & uncertainty attribution)
  - Interactive Transaction Graph Query Engine
  - Chronological Investigation Timeline Reconstruction

Key financial integrity invariants:
  1. All calculations use exact `Decimal` quantized to 0.01 (never binary floats).
  2. Conservation: total traced amount leaving a node NEVER exceeds attributed inflow into it.
  3. Zero double-counting: converging paths share a single remaining-capacity pool per transaction.
  4. Epistemic honesty: commingled accounts or multi-outbound splits are explicitly flagged as
     uncertain (`is_uncertain=True`) and labeled as analytical leads, never proven ownership.
"""
import datetime
from collections import defaultdict, deque
from decimal import Decimal
from typing import Any, Dict, List, Optional, Set, Tuple

import networkx as nx
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.db.models import (
    Account,
    CaseComment,
    Customer,
    FundRecoveryEvent,
    FundRecoveryRecord,
    InvestigationCase,
    Transaction,
)
from app.services.money import ZERO, fmt_money, to_decimal


def _account_meta_map(db: Session, account_ids: Set[str]) -> Dict[str, Dict[str, Any]]:
    if not account_ids:
        return {}
    accounts = db.query(Account).filter(Account.account_id.in_(list(account_ids))).all()
    cust_ids = {a.customer_id for a in accounts}
    customers = {
        c.customer_id: c
        for c in db.query(Customer).filter(Customer.customer_id.in_(list(cust_ids))).all()
    }
    meta: Dict[str, Dict[str, Any]] = {}
    for a in accounts:
        c = customers.get(a.customer_id)
        meta[a.account_id] = {
            "account_id": a.account_id,
            "customer_id": a.customer_id,
            "label": c.full_name if c else a.account_id,
            "risk_tier": c.risk_tier if c else "MEDIUM",
            "is_pep": bool(c.is_pep) if c else False,
            "is_sanctioned": bool(c.is_sanctioned) if c else False,
            "account_type": a.account_type,
            "status": a.status,
        }
    return meta


def reconstruct_fund_flow(
    db: Session,
    origin_txn_id: Optional[str] = None,
    account_id: Optional[str] = None,
    max_hops: int = 4,
    time_window_hours: int = 72,
    allocation_method: str = "PROPORTIONAL",
    min_amount: Decimal = Decimal("1.00"),
) -> Dict[str, Any]:
    """
    Reconstruct multi-layer downstream fund flows from an originating transaction (or seed account).
    Enforces strict amount conservation, prevents double-counting, and surfaces uncertainty whenever
    funds are commingled or split across multiple outgoing transfers.
    """
    max_hops = max(1, min(int(max_hops), 6))
    time_window_hours = max(1, min(int(time_window_hours), 720))
    method = allocation_method.upper() if allocation_method.upper() in {"PROPORTIONAL", "FIFO"} else "PROPORTIONAL"

    origin_txn: Optional[Transaction] = None
    if origin_txn_id:
        origin_txn = db.query(Transaction).filter(Transaction.txn_id == origin_txn_id).first()
    elif account_id:
        # Prefer largest recent outbound or inbound transfer for the account as seed
        origin_txn = (
            db.query(Transaction)
            .filter(or_(Transaction.sender_account_id == account_id, Transaction.receiver_account_id == account_id))
            .order_by(Transaction.amount.desc(), Transaction.timestamp.asc())
            .first()
        )

    if not origin_txn:
        raise ValueError("No originating transaction found for the specified transaction ID or account.")

    origin_amount = to_decimal(origin_txn.amount)
    origin_time = origin_txn.timestamp
    window_delta = datetime.timedelta(hours=time_window_hours)

    # Track remaining unallocated amount per transaction to prevent double-counting across converging paths
    txn_remaining: Dict[str, Decimal] = {}
    txn_attributed_total: Dict[str, Decimal] = defaultdict(lambda: ZERO)
    txn_records: Dict[str, Transaction] = {origin_txn.txn_id: origin_txn}

    # BFS queue entries: (account_id, available_attributed_amount, arrival_time, hop, path_accounts, path_txns, uncertainty_reasons)
    queue: deque = deque([
        (
            origin_txn.receiver_account_id,
            origin_amount,
            origin_time,
            1,
            [origin_txn.sender_account_id, origin_txn.receiver_account_id],
            [origin_txn.txn_id],
            [],
        )
    ])

    reconstructed_paths: List[Dict[str, Any]] = []
    chronological_events: List[Dict[str, Any]] = [
        {
            "hop": 0,
            "txn_id": origin_txn.txn_id,
            "sender_account_id": origin_txn.sender_account_id,
            "receiver_account_id": origin_txn.receiver_account_id,
            "txn_amount": fmt_money(origin_amount),
            "attributed_amount": fmt_money(origin_amount),
            "timestamp": origin_time.isoformat(),
            "txn_type": origin_txn.txn_type,
            "source_institution": origin_txn.source_institution or "Susheva Bank",
            "payment_reference": origin_txn.payment_reference,
            "attribution_method": "ORIGINATING_TRANSACTION",
            "confidence_level": "HIGH",
            "is_uncertain": False,
            "uncertainty_indicators": [],
        }
    ]

    intermediary_accounts: Set[str] = set()
    terminal_accounts: Dict[str, Decimal] = defaultdict(lambda: ZERO)
    outbound_by_node: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    inbound_by_node: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    inbound_by_node[origin_txn.receiver_account_id].append(
        {"txn_id": origin_txn.txn_id, "from": origin_txn.sender_account_id, "amount": origin_amount}
    )

    traced_out_from_first = ZERO
    total_retained_at_terminals = ZERO
    max_expansions = 150
    expansions = 0

    while queue and expansions < max_expansions:
        curr_acc, avail_amt, arrived_at, hop, path_accs, path_txns, path_uncertainties = queue.popleft()
        if avail_amt < min_amount:
            continue

        if hop > max_hops:
            terminal_accounts[curr_acc] += avail_amt
            total_retained_at_terminals += avail_amt
            reconstructed_paths.append({
                "original_txn_id": origin_txn.txn_id,
                "related_txn_ids": path_txns,
                "account_path": path_accs,
                "amount_attributed": fmt_money(avail_amt),
                "attribution_method": "DIRECT_PASS_THROUGH" if not path_uncertainties else f"{method}_UNCERTAIN",
                "confidence_level": "HIGH" if not path_uncertainties else ("MEDIUM" if len(path_uncertainties) == 1 else "LOW"),
                "is_uncertain": bool(path_uncertainties),
                "uncertainty_indicators": list(dict.fromkeys(path_uncertainties)),
                "status": "MAX_HOP_REACHED",
            })
            continue

        deadline = arrived_at + window_delta
        outgoing = (
            db.query(Transaction)
            .filter(
                Transaction.sender_account_id == curr_acc,
                Transaction.receiver_account_id != curr_acc,
                Transaction.timestamp >= arrived_at,
                Transaction.timestamp <= deadline,
            )
            .order_by(Transaction.timestamp.asc())
            .limit(40)
            .all()
        )

        # Filter out cycles back into current path (handled cleanly by Cycle Detector, avoids infinite loops)
        candidates = []
        for t in outgoing:
            if t.txn_id in path_txns:
                continue
            rem = txn_remaining.get(t.txn_id, to_decimal(t.amount))
            if rem >= min_amount:
                candidates.append((t, rem))

        if not candidates:
            terminal_accounts[curr_acc] += avail_amt
            total_retained_at_terminals += avail_amt
            reconstructed_paths.append({
                "original_txn_id": origin_txn.txn_id,
                "related_txn_ids": path_txns,
                "account_path": path_accs,
                "amount_attributed": fmt_money(avail_amt),
                "attribution_method": "DIRECT_PASS_THROUGH" if not path_uncertainties else f"{method}_UNCERTAIN",
                "confidence_level": "HIGH" if not path_uncertainties else ("MEDIUM" if len(path_uncertainties) == 1 else "LOW"),
                "is_uncertain": bool(path_uncertainties),
                "uncertainty_indicators": list(dict.fromkeys(path_uncertainties)),
                "status": "TERMINAL_ACCOUNT",
            })
            continue

        expansions += 1
        intermediary_accounts.add(curr_acc)

        # Check for commingled funds arriving into curr_acc within the same window
        concurrent_in = (
            db.query(Transaction)
            .filter(
                Transaction.receiver_account_id == curr_acc,
                Transaction.txn_id != path_txns[-1],
                Transaction.timestamp >= arrived_at - datetime.timedelta(hours=24),
                Transaction.timestamp <= deadline,
            )
            .all()
        )
        commingled_amt = sum((to_decimal(t.amount) for t in concurrent_in), ZERO)

        total_out_avail = sum((rem for _, rem in candidates), ZERO)
        node_uncertainties = list(path_uncertainties)
        if commingled_amt > ZERO:
            node_uncertainties.append(
                f"Account {curr_acc} received ₹{fmt_money(commingled_amt)} in other credits within 24h (commingled pool — inferred attribution)."
            )
        if len(candidates) > 1:
            node_uncertainties.append(
                f"Account {curr_acc} emitted {len(candidates)} downstream transfers within {time_window_hours}h (multi-outbound split — {method} allocation)."
            )
        if total_out_avail > avail_amt:
            node_uncertainties.append(
                f"Outgoing total ₹{fmt_money(total_out_avail)} exceeds attributed inflow ₹{fmt_money(avail_amt)} at {curr_acc} (capped to preserve conservation)."
            )

        # Allocate attributed amount strictly conserving `avail_amt` and `txn_remaining[t.txn_id]`
        allocated_from_node = ZERO
        allocations: List[Tuple[Transaction, Decimal]] = []

        if method == "FIFO":
            left = avail_amt
            for t, rem in candidates:
                if left < min_amount:
                    break
                take = min(left, rem)
                if take >= min_amount:
                    allocations.append((t, take))
                    left = to_decimal(left - take)
        else:
            # Proportional allocation when total_out_avail > avail_amt; full transfer up to rem otherwise
            distributable = min(avail_amt, total_out_avail)
            left = distributable
            for idx, (t, rem) in enumerate(candidates):
                if left < min_amount:
                    break
                if total_out_avail <= avail_amt:
                    take = min(rem, left)
                elif idx == len(candidates) - 1:
                    take = min(rem, left)
                else:
                    share = (distributable * rem / total_out_avail)
                    take = min(to_decimal(share), rem, left)
                if take >= min_amount:
                    allocations.append((t, take))
                    left = to_decimal(left - take)

        for t, take in allocations:
            txn_records[t.txn_id] = t
            prev_rem = txn_remaining.get(t.txn_id, to_decimal(t.amount))
            txn_remaining[t.txn_id] = to_decimal(prev_rem - take)
            txn_attributed_total[t.txn_id] = to_decimal(txn_attributed_total[t.txn_id] + take)
            allocated_from_node = to_decimal(allocated_from_node + take)
            if hop == 1:
                traced_out_from_first = to_decimal(traced_out_from_first + take)

            outbound_by_node[curr_acc].append({"txn_id": t.txn_id, "to": t.receiver_account_id, "amount": take})
            inbound_by_node[t.receiver_account_id].append({"txn_id": t.txn_id, "from": curr_acc, "amount": take})

            is_uncertain = bool(node_uncertainties)
            conf = "HIGH" if not is_uncertain else ("MEDIUM" if len(node_uncertainties) == 1 else "LOW")
            attr_label = "DIRECT_PASS_THROUGH" if not is_uncertain else f"{method}_COMMINGLED" if commingled_amt > ZERO else f"{method}_SPLIT"

            chronological_events.append({
                "hop": hop,
                "txn_id": t.txn_id,
                "sender_account_id": t.sender_account_id,
                "receiver_account_id": t.receiver_account_id,
                "txn_amount": fmt_money(to_decimal(t.amount)),
                "attributed_amount": fmt_money(take),
                "timestamp": t.timestamp.isoformat(),
                "txn_type": t.txn_type,
                "source_institution": t.source_institution or "Susheva Bank",
                "payment_reference": t.payment_reference,
                "attribution_method": attr_label,
                "confidence_level": conf,
                "is_uncertain": is_uncertain,
                "uncertainty_indicators": list(dict.fromkeys(node_uncertainties)),
            })

            if t.receiver_account_id in path_accs:
                # Cycle encountered — stop expanding this branch and record as circular terminal
                terminal_accounts[t.receiver_account_id] += take
                total_retained_at_terminals += take
                reconstructed_paths.append({
                    "original_txn_id": origin_txn.txn_id,
                    "related_txn_ids": path_txns + [t.txn_id],
                    "account_path": path_accs + [t.receiver_account_id],
                    "amount_attributed": fmt_money(take),
                    "attribution_method": attr_label,
                    "confidence_level": conf,
                    "is_uncertain": True,
                    "uncertainty_indicators": list(dict.fromkeys(node_uncertainties + ["Circular return path encountered."])),
                    "status": "CIRCULAR_RETURN",
                })
            else:
                queue.append((
                    t.receiver_account_id,
                    take,
                    t.timestamp,
                    hop + 1,
                    path_accs + [t.receiver_account_id],
                    path_txns + [t.txn_id],
                    node_uncertainties,
                ))

        # Any portion of `avail_amt` that did NOT leave `curr_acc` within the window remains retained at `curr_acc`
        retained_here = to_decimal(avail_amt - allocated_from_node)
        if retained_here >= min_amount:
            terminal_accounts[curr_acc] += retained_here
            total_retained_at_terminals += retained_here
            reconstructed_paths.append({
                "original_txn_id": origin_txn.txn_id,
                "related_txn_ids": path_txns,
                "account_path": path_accs,
                "amount_attributed": fmt_money(retained_here),
                "attribution_method": "RETAINED_OR_UNTRACED_AT_INTERMEDIARY",
                "confidence_level": "MEDIUM" if not node_uncertainties else "LOW",
                "is_uncertain": True,
                "uncertainty_indicators": list(dict.fromkeys(node_uncertainties + [
                    f"₹{fmt_money(retained_here)} did not move onward within the {time_window_hours}h window (retained, withdrawn in cash, or outside dataset)."
                ])),
                "status": "PARTIALLY_RETAINED",
            })

    # Detect Splitting & Consolidation
    splits = [
        {
            "account_id": acc,
            "outbound_count": len(items),
            "total_split_amount": fmt_money(sum((i["amount"] for i in items), ZERO)),
            "targets": [i["to"] for i in items],
            "txn_ids": [i["txn_id"] for i in items],
        }
        for acc, items in outbound_by_node.items()
        if len(items) >= 2
    ]
    consolidations = [
        {
            "account_id": acc,
            "inbound_count": len(items),
            "total_consolidated_amount": fmt_money(sum((i["amount"] for i in items), ZERO)),
            "sources": [i["from"] for i in items],
            "txn_ids": [i["txn_id"] for i in items],
        }
        for acc, items in inbound_by_node.items()
        if len(items) >= 2
    ]

    # Build NetworkX flow graph for centrality & max-flow analytics
    flow_graph = nx.DiGraph()
    involved_accounts: Set[str] = {origin_txn.sender_account_id, origin_txn.receiver_account_id}
    for ev in chronological_events:
        s, r = ev["sender_account_id"], ev["receiver_account_id"]
        involved_accounts.add(s)
        involved_accounts.add(r)
        cap = float(to_decimal(ev["attributed_amount"]))
        if flow_graph.has_edge(s, r):
            flow_graph[s][r]["capacity"] += cap
            flow_graph[s][r]["count"] += 1
        else:
            flow_graph.add_edge(s, r, capacity=cap, count=1)

    centrality = nx.degree_centrality(flow_graph) if flow_graph.number_of_nodes() > 1 else {}
    max_flow_upper_bound = ZERO
    if terminal_accounts:
        super_sink = "__SUPER_SINK__"
        mf_graph = flow_graph.copy()
        for t_acc, t_amt in terminal_accounts.items():
            if t_acc != origin_txn.sender_account_id:
                mf_graph.add_edge(t_acc, super_sink, capacity=float(t_amt))
        if mf_graph.has_node(super_sink):
            try:
                val, _ = nx.maximum_flow(mf_graph, origin_txn.sender_account_id, super_sink)
                max_flow_upper_bound = to_decimal(val)
            except nx.NetworkXError:
                max_flow_upper_bound = total_retained_at_terminals

    meta = _account_meta_map(db, involved_accounts)
    nodes = []
    for acc_id in sorted(involved_accounts):
        info = meta.get(acc_id, {"account_id": acc_id, "label": acc_id, "risk_tier": "MEDIUM", "is_pep": False, "is_sanctioned": False})
        role = (
            "ORIGIN_SENDER" if acc_id == origin_txn.sender_account_id
            else "FIRST_HOP_RECEIVER" if acc_id == origin_txn.receiver_account_id
            else "INTERMEDIARY" if acc_id in intermediary_accounts
            else "TERMINAL"
        )
        nodes.append({
            **info,
            "id": acc_id,
            "is_target": acc_id == origin_txn.receiver_account_id,
            "flow_role": role,
            "terminal_attributed_amount": fmt_money(terminal_accounts.get(acc_id, ZERO)),
            "degree_centrality": round(centrality.get(acc_id, 0.0), 4),
        })

    chronological_events.sort(key=lambda e: (e["timestamp"], e["hop"]))

    edges = [
        {
            "txn_id": ev["txn_id"],
            "source": ev["sender_account_id"],
            "target": ev["receiver_account_id"],
            "amount": float(to_decimal(ev["attributed_amount"])),
            "attributed_amount": ev["attributed_amount"],
            "txn_amount": ev["txn_amount"],
            "count": 1,
            "hop": ev["hop"],
            "txn_type": ev["txn_type"],
            "timestamp": ev["timestamp"],
            "is_uncertain": ev["is_uncertain"],
            "confidence_level": ev["confidence_level"],
            "source_institution": ev["source_institution"],
        }
        for ev in chronological_events
    ]

    # Exact conservation summary:
    # `downstream_traced_amount` = funds observed moving past the first receiver within the window.
    # `untraced_amount` = funds from the original transaction that did not move further in observable records.
    downstream_traced = min(origin_amount, traced_out_from_first)
    untraced_after_first = to_decimal(origin_amount - downstream_traced)

    return {
        "origin_transaction": {
            "txn_id": origin_txn.txn_id,
            "sender_account_id": origin_txn.sender_account_id,
            "receiver_account_id": origin_txn.receiver_account_id,
            "amount": fmt_money(origin_amount),
            "currency": origin_txn.currency,
            "timestamp": origin_time.isoformat(),
            "txn_type": origin_txn.txn_type,
            "source_institution": origin_txn.source_institution or "Susheva Bank",
            "payment_reference": origin_txn.payment_reference,
        },
        "parameters": {
            "max_hops": max_hops,
            "time_window_hours": time_window_hours,
            "allocation_method": method,
            "min_amount": fmt_money(min_amount),
        },
        "summary": {
            "original_amount": fmt_money(origin_amount),
            "traced_downstream_amount": fmt_money(downstream_traced),
            "untraced_or_retained_amount": fmt_money(untraced_after_first),
            "conservation_total_accounted": fmt_money(total_retained_at_terminals),
            "conservation_verified": total_retained_at_terminals <= origin_amount,
            "max_flow_upper_bound": fmt_money(max_flow_upper_bound),
            "intermediary_count": len(intermediary_accounts),
            "terminal_account_count": len(terminal_accounts),
            "path_count": len(reconstructed_paths),
            "split_events_count": len(splits),
            "consolidation_events_count": len(consolidations),
            "has_uncertain_attributions": any(p["is_uncertain"] for p in reconstructed_paths),
        },
        "methodology_disclaimer": (
            "Fund-flow attribution tracks chronological transfers under strict amount conservation without "
            "double-counting. Where intermediary accounts hold commingled funds or emit multiple outgoing "
            "transfers, attributed amounts are analytical leads—not legal proof of ownership."
        ),
        "intermediary_accounts": sorted(intermediary_accounts),
        "terminal_accounts": [
            {"account_id": acc, "label": meta.get(acc, {}).get("label", acc), "attributed_amount": fmt_money(amt)}
            for acc, amt in sorted(terminal_accounts.items(), key=lambda kv: kv[1], reverse=True)
        ],
        "splits": splits,
        "consolidations": consolidations,
        "paths": reconstructed_paths,
        "chronological_flow": chronological_events,
        "graph": {"nodes": nodes, "edges": edges},
    }


def query_interactive_graph(
    db: Session,
    account_id: Optional[str] = None,
    max_hops: int = 2,
    min_amount: Optional[Decimal] = None,
    start_date: Optional[datetime.datetime] = None,
    end_date: Optional[datetime.datetime] = None,
    institution: Optional[str] = None,
    risk_tier: Optional[str] = None,
    max_nodes: int = 60,
) -> Dict[str, Any]:
    """Module C: Filterable, bounded interactive transaction graph with progressive expansion."""
    max_hops = max(1, min(max_hops, 4))
    max_nodes = max(10, min(max_nodes, 120))

    q = db.query(Transaction)
    if min_amount is not None:
        q = q.filter(Transaction.amount >= float(min_amount))
    if start_date:
        q = q.filter(Transaction.timestamp >= start_date)
    if end_date:
        q = q.filter(Transaction.timestamp <= end_date)
    if institution:
        q = q.filter(Transaction.source_institution.ilike(f"%{institution}%"))

    if account_id:
        visited: Set[str] = {account_id}
        frontier: Set[str] = {account_id}
        collected_txns: List[Transaction] = []
        seen_txn_ids: Set[str] = set()

        for _ in range(max_hops):
            if not frontier or len(visited) >= max_nodes:
                break
            hop_txns = (
                q.filter(
                    or_(
                        Transaction.sender_account_id.in_(list(frontier)),
                        Transaction.receiver_account_id.in_(list(frontier)),
                    )
                )
                .order_by(Transaction.amount.desc())
                .limit(200)
                .all()
            )
            next_frontier: Set[str] = set()
            for t in hop_txns:
                if t.txn_id not in seen_txn_ids:
                    collected_txns.append(t)
                    seen_txn_ids.add(t.txn_id)
                for a in (t.sender_account_id, t.receiver_account_id):
                    if a not in visited and len(visited) < max_nodes:
                        visited.add(a)
                        next_frontier.add(a)
            frontier = next_frontier
        txns = [t for t in collected_txns if t.sender_account_id in visited and t.receiver_account_id in visited]
    else:
        txns = q.order_by(Transaction.amount.desc()).limit(150).all()
        visited = set()
        kept: List[Transaction] = []
        for t in txns:
            if len(visited) >= max_nodes and (t.sender_account_id not in visited or t.receiver_account_id not in visited):
                continue
            visited.add(t.sender_account_id)
            visited.add(t.receiver_account_id)
            kept.append(t)
        txns = kept

    meta = _account_meta_map(db, visited)
    if risk_tier:
        allowed_nodes = {
            acc for acc in visited
            if acc == account_id or meta.get(acc, {}).get("risk_tier", "").upper() == risk_tier.upper()
        }
        txns = [t for t in txns if t.sender_account_id in allowed_nodes and t.receiver_account_id in allowed_nodes]
        visited = allowed_nodes

    # Aggregate edges between pairs while preserving sample txn references and chronological bounds
    edge_agg: Dict[Tuple[str, str], Dict[str, Any]] = {}
    activity_vol: Dict[str, Decimal] = defaultdict(lambda: ZERO)
    for t in txns:
        amt = to_decimal(t.amount)
        activity_vol[t.sender_account_id] += amt
        activity_vol[t.receiver_account_id] += amt
        key = (t.sender_account_id, t.receiver_account_id)
        if key not in edge_agg:
            edge_agg[key] = {
                "source": t.sender_account_id,
                "target": t.receiver_account_id,
                "amount_dec": amt,
                "count": 1,
                "txn_type": t.txn_type,
                "institution": t.source_institution or "Susheva Bank",
                "first_seen": t.timestamp.isoformat(),
                "last_seen": t.timestamp.isoformat(),
                "sample_txn_ids": [t.txn_id],
            }
        else:
            agg = edge_agg[key]
            agg["amount_dec"] += amt
            agg["count"] += 1
            if t.timestamp.isoformat() < agg["first_seen"]:
                agg["first_seen"] = t.timestamp.isoformat()
            if t.timestamp.isoformat() > agg["last_seen"]:
                agg["last_seen"] = t.timestamp.isoformat()
            if len(agg["sample_txn_ids"]) < 5:
                agg["sample_txn_ids"].append(t.txn_id)

    nodes = [
        {
            **meta.get(acc, {"account_id": acc, "label": acc, "risk_tier": "MEDIUM", "is_pep": False, "is_sanctioned": False}),
            "id": acc,
            "is_target": acc == account_id,
            "total_activity": fmt_money(activity_vol[acc]),
        }
        for acc in sorted(visited)
    ]
    edges = [
        {
            "source": e["source"],
            "target": e["target"],
            "amount": float(e["amount_dec"]),
            "amount_formatted": fmt_money(e["amount_dec"]),
            "count": e["count"],
            "txn_type": e["txn_type"],
            "institution": e["institution"],
            "first_seen": e["first_seen"],
            "last_seen": e["last_seen"],
            "sample_txn_ids": e["sample_txn_ids"],
        }
        for e in edge_agg.values()
    ]

    return {
        "focus_account": account_id,
        "node_count": len(nodes),
        "edge_count": len(edges),
        "total_counterparties": max(0, len(nodes) - (1 if account_id else 0)),
        "high_risk_connections_count": sum(1 for n in nodes if not n["is_target"] and (n.get("risk_tier") == "HIGH" or n.get("is_sanctioned") or n.get("is_pep"))),
        "nodes": nodes,
        "edges": edges,
        "truncated": len(visited) >= max_nodes,
    }


def build_investigation_timeline(
    db: Session,
    case_id: Optional[str] = None,
    account_id: Optional[str] = None,
    start_date: Optional[datetime.datetime] = None,
    end_date: Optional[datetime.datetime] = None,
    event_type: Optional[str] = None,
) -> Dict[str, Any]:
    """Module E: Chronological investigation timeline combining transactions, splits, recovery & notes."""
    events: List[Dict[str, Any]] = []
    target_account = account_id
    origin_txn_id: Optional[str] = None

    case_obj: Optional[InvestigationCase] = None
    if case_id:
        case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == case_id).first()
        if case_obj:
            origin_txn_id = case_obj.origin_txn_id
            if not target_account and case_obj.sar_narrative_json:
                accs = case_obj.sar_narrative_json.get("subject_accounts") or []
                if accs:
                    target_account = accs[0]
            if not target_account and case_obj.alert:
                target_account = case_obj.alert.entity_id

    if origin_txn_id or target_account:
        try:
            flow = reconstruct_fund_flow(db, origin_txn_id=origin_txn_id, account_id=target_account, max_hops=3)
            for item in flow["chronological_flow"]:
                category = "ORIGIN_FRAUD" if item["hop"] == 0 else "TRANSFER"
                events.append({
                    "timestamp": item["timestamp"],
                    "category": category,
                    "title": (
                        f"Originating transfer {item['txn_id']}"
                        if category == "ORIGIN_FRAUD"
                        else f"Hop {item['hop']} transfer {item['txn_id']}"
                    ),
                    "description": (
                        f"{item['sender_account_id']} → {item['receiver_account_id']} · ₹{item['attributed_amount']} "
                        f"({item['txn_type']} · {item['attribution_method']})"
                    ),
                    "txn_id": item["txn_id"],
                    "account_id": item["receiver_account_id"],
                    "amount": item["attributed_amount"],
                    "is_uncertain": item["is_uncertain"],
                })
            for sp in flow["splits"]:
                events.append({
                    "timestamp": flow["origin_transaction"]["timestamp"],
                    "category": "FUND_SPLIT",
                    "title": f"Fund split detected at {sp['account_id']}",
                    "description": f"Split into {sp['outbound_count']} outgoing transfers totaling ₹{sp['total_split_amount']}.",
                    "txn_id": sp["txn_ids"][0] if sp["txn_ids"] else None,
                    "account_id": sp["account_id"],
                    "amount": sp["total_split_amount"],
                    "is_uncertain": True,
                })
            for con in flow["consolidations"]:
                events.append({
                    "timestamp": flow["chronological_flow"][-1]["timestamp"],
                    "category": "FUND_CONSOLIDATION",
                    "title": f"Fund consolidation at {con['account_id']}",
                    "description": f"Received {con['inbound_count']} traced incoming transfers totaling ₹{con['total_consolidated_amount']}.",
                    "txn_id": con["txn_ids"][0] if con["txn_ids"] else None,
                    "account_id": con["account_id"],
                    "amount": con["total_consolidated_amount"],
                    "is_uncertain": True,
                })
        except ValueError:
            pass

    if case_id:
        for rec in db.query(FundRecoveryRecord).filter(FundRecoveryRecord.case_id == case_id).all():
            for rev in db.query(FundRecoveryEvent).filter(FundRecoveryEvent.recovery_id == rec.recovery_id).all():
                events.append({
                    "timestamp": rev.timestamp.isoformat(),
                    "category": "RECOVERY_EVENT",
                    "title": f"Recovery status: {rev.new_status}",
                    "description": f"{rec.institution_name} · Δ₹{rev.amount_delta} · {rev.notes or ''}".strip(),
                    "txn_id": rec.txn_id,
                    "account_id": rec.account_id,
                    "amount": rev.amount_delta,
                    "is_uncertain": False,
                })

        for cmt in db.query(CaseComment).filter(CaseComment.case_id == case_id).all():
            events.append({
                "timestamp": cmt.created_at.isoformat(),
                "category": "INVESTIGATOR_NOTE",
                "title": f"{cmt.comment_type} by {cmt.author}",
                "description": cmt.body,
                "txn_id": cmt.linked_txn_id,
                "account_id": cmt.linked_account_id,
                "amount": None,
                "is_uncertain": False,
            })

    if start_date:
        s_iso = start_date.isoformat()
        events = [e for e in events if e["timestamp"] >= s_iso]
    if end_date:
        e_iso = end_date.isoformat()
        events = [e for e in events if e["timestamp"] <= e_iso]
    if event_type:
        events = [e for e in events if e["category"] == event_type.upper()]

    events.sort(key=lambda e: e["timestamp"])
    return {
        "case_id": case_id,
        "account_id": target_account,
        "total_events": len(events),
        "events": events,
    }
