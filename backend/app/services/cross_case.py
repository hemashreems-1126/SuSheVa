"""
Module I: Cross-Case Account Intelligence (with strict case-level authorization).

Searches accounts, intermediary hops, and shared payment references across authorized
investigations without ever exposing data from unauthorized cases.
"""
from collections import defaultdict
from typing import Any, Dict, List, Optional, Set

from sqlalchemy.orm import Session

from app.db.models import InvestigationCase, Transaction
from app.security import UserContext


def _extract_case_accounts(case: InvestigationCase) -> Set[str]:
    accounts: Set[str] = set()
    if case.alert and case.alert.entity_id:
        accounts.add(case.alert.entity_id)
    nar = case.sar_narrative_json or {}
    for a in nar.get("subject_accounts") or []:
        accounts.add(a)
    ev = case.subagent_evidence_json or {}
    graph = ev.get("graph_data") or {}
    for node in graph.get("nodes") or []:
        if node.get("id"):
            accounts.add(node["id"])
    return accounts


def analyze_cross_case_intelligence(
    db: Session,
    user: UserContext,
    account_query: Optional[str] = None,
    min_shared_cases: int = 2,
) -> Dict[str, Any]:
    all_cases = db.query(InvestigationCase).order_by(InvestigationCase.created_at.desc()).all()

    authorized_cases: List[InvestigationCase] = []
    restricted_count = 0
    for c in all_cases:
        if user.can_access_case(c.case_id, c.allowed_roles_json):
            authorized_cases.append(c)
        else:
            restricted_count += 1

    account_to_cases: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    case_accounts_map: Dict[str, Set[str]] = {}

    for c in authorized_cases:
        accs = _extract_case_accounts(c)
        case_accounts_map[c.case_id] = accs
        for acc in accs:
            if account_query and account_query.strip().lower() not in acc.lower():
                continue
            account_to_cases[acc].append({
                "case_id": c.case_id,
                "title": c.title or c.subject_name or c.case_id,
                "status": c.status,
                "filing_decision": c.filing_decision,
                "risk_band": c.final_risk_band,
                "complaint_ref": c.complaint_ref,
                "is_primary_subject": (c.alert and c.alert.entity_id == acc) or acc in ((c.sar_narrative_json or {}).get("subject_accounts") or []),
            })

    # Recurring accounts across cases (or matching explicit account search)
    recurring_accounts = []
    for acc, linked in account_to_cases.items():
        if account_query or len(linked) >= min_shared_cases:
            recurring_accounts.append({
                "account_id": acc,
                "case_count": len(linked),
                "cases": linked,
                "role_summary": (
                    "Recurring subject/intermediary across multiple cases"
                    if len(linked) >= 2
                    else "Single authorized case match"
                ),
            })
    recurring_accounts.sort(key=lambda r: r["case_count"], reverse=True)

    # Overlapping case pairs (cases sharing at least 1 account)
    overlapping_networks = []
    auth_ids = [c.case_id for c in authorized_cases]
    for i in range(len(auth_ids)):
        for j in range(i + 1, len(auth_ids)):
            c1, c2 = auth_ids[i], auth_ids[j]
            shared = sorted(case_accounts_map[c1] & case_accounts_map[c2])
            if shared:
                overlapping_networks.append({
                    "case_a": c1,
                    "case_b": c2,
                    "shared_account_count": len(shared),
                    "shared_accounts": shared[:10],
                })

    # Shared payment references across transactions linked to authorized accounts
    all_auth_accounts = set().union(*case_accounts_map.values()) if case_accounts_map else set()
    shared_references = []
    if all_auth_accounts:
        ref_txns = (
            db.query(Transaction)
            .filter(
                Transaction.payment_reference.isnot(None),
                Transaction.payment_reference != "",
            )
            .limit(1000)
            .all()
        )
        by_ref: Dict[str, List[Transaction]] = defaultdict(list)
        for t in ref_txns:
            if t.sender_account_id in all_auth_accounts or t.receiver_account_id in all_auth_accounts:
                by_ref[t.payment_reference].append(t)
        for ref, tlist in by_ref.items():
            if len(tlist) >= 2:
                shared_references.append({
                    "payment_reference": ref,
                    "transaction_count": len(tlist),
                    "txn_ids": [t.txn_id for t in tlist[:10]],
                    "accounts": sorted({t.sender_account_id for t in tlist} | {t.receiver_account_id for t in tlist}),
                })

    # Build lightweight cross-case graph (cases + shared accounts)
    nodes = []
    edges = []
    seen_nodes = set()
    for item in recurring_accounts[:20]:
        acc = item["account_id"]
        if acc not in seen_nodes:
            nodes.append({"id": acc, "label": acc, "node_kind": "ACCOUNT", "case_count": item["case_count"]})
            seen_nodes.add(acc)
        for c in item["cases"]:
            cid = c["case_id"]
            if cid not in seen_nodes:
                nodes.append({"id": cid, "label": c["title"], "node_kind": "CASE", "risk_band": c["risk_band"]})
                seen_nodes.add(cid)
            edges.append({"source": cid, "target": acc, "is_primary": c["is_primary_subject"]})

    return {
        "authorized_cases_scanned": len(authorized_cases),
        "restricted_cases_excluded": restricted_count,
        "recurring_accounts": recurring_accounts[:40],
        "overlapping_networks": overlapping_networks[:30],
        "shared_payment_references": shared_references[:20],
        "cross_case_graph": {"nodes": nodes, "edges": edges},
        "access_policy_note": (
            f"Results strictly scoped to caller role '{user.role}'. "
            f"{restricted_count} case(s) outside caller authorization were excluded without disclosing details."
        ),
    }


def linked_cases_for(db: Session, user: UserContext, case_id: str) -> Dict[str, Any]:
    """Other cases (that the user may see) sharing at least one account with this case."""
    target = db.query(InvestigationCase).filter(InvestigationCase.case_id == case_id).first()
    if not target:
        raise ValueError(f"Investigation case '{case_id}' not found.")
    mine = _extract_case_accounts(target)
    subject = set((target.sar_narrative_json or {}).get("subject_accounts") or [])
    links: List[Dict[str, Any]] = []
    restricted = 0
    for c in db.query(InvestigationCase).filter(InvestigationCase.case_id != case_id).all():
        shared = mine & _extract_case_accounts(c)
        if not shared:
            continue
        if not user.can_access_case(c.case_id, c.allowed_roles_json):
            restricted += 1
            continue
        links.append({
            "case_id": c.case_id,
            "subject_name": c.subject_name,
            "filing_decision": c.filing_decision,
            "filing_tier": c.filing_tier,
            "headline": c.headline,
            "shared_accounts": sorted(shared)[:10],
            "shares_subject": bool(subject & shared),
            "reviewed": bool(c.feedback),
        })
    links.sort(key=lambda l: (not l["shares_subject"], -len(l["shared_accounts"])))
    return {"case_id": case_id, "accounts_in_case": len(mine), "linked_cases": links[:30],
            "restricted_cases_excluded": restricted}
