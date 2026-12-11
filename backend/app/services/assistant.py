"""
Module J: Grounded Natural Language Investigation Assistant.

Strictly tool-backed: every numerical claim, account, and transaction ID is retrieved
from validated SQL and graph analytical tools—never invented by a language model.
Respects case-level authorization and persists scoped conversation history.
"""
import re
from collections import defaultdict
from decimal import Decimal
from typing import Any, Dict, List, Optional

from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.db.models import AssistantMessage, FundRecoveryRecord, InvestigationCase, Transaction
from app.security import UserContext, assert_case_access
from app.services.cross_case import analyze_cross_case_intelligence
from app.services.fund_flow import reconstruct_fund_flow
from app.services.money import ZERO, fmt_money, to_decimal
from app.services.network_discovery import detect_circular_flows
from app.services.risk_engine import score_account_risk


_ACCT_RE = re.compile(r"\b(?:ACC|SB|IBM)_[A-Z0-9_]+\b", re.IGNORECASE)
_TXN_RE = re.compile(r"\b(?:TXN|ING|API_DEMO|IBM_TXN)_[A-Z0-9_]+\b", re.IGNORECASE)
_AMOUNT_RE = re.compile(r"(?:above|over|greater than|exceeding|>=|>)\s*₹?\s*([\d,]+(?:\.\d+)?)", re.IGNORECASE)


def _resolve_case_context(db: Session, case_id: Optional[str], user: UserContext) -> Dict[str, Any]:
    if not case_id:
        return {"case": None, "subject_account": None, "origin_txn_id": None}
    case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == case_id).first()
    if not case_obj:
        raise ValueError(f"Investigation case '{case_id}' not found.")
    assert_case_access(user, case_id, case_obj.allowed_roles_json)

    subject_account = None
    if case_obj.sar_narrative_json:
        accs = case_obj.sar_narrative_json.get("subject_accounts") or []
        if accs:
            subject_account = accs[0]
    if not subject_account and case_obj.alert:
        subject_account = case_obj.alert.entity_id

    return {
        "case": case_obj,
        "subject_account": subject_account,
        "origin_txn_id": case_obj.origin_txn_id,
    }


def answer_investigation_question(
    db: Session,
    question: str,
    user: UserContext,
    case_id: Optional[str] = None,
    session_id: str = "default",
) -> Dict[str, Any]:
    """Execute grounded analytical tools to answer an investigator's natural-language query."""
    q_clean = question.strip()
    if not q_clean:
        raise ValueError("Question cannot be empty.")

    ctx = _resolve_case_context(db, case_id, user)
    case_obj: Optional[InvestigationCase] = ctx["case"]
    q_lower = q_clean.lower()

    # Extract explicit account/txn identifiers mentioned in question
    mentioned_accounts = _ACCT_RE.findall(q_clean)
    mentioned_txns = _TXN_RE.findall(q_clean)
    target_account = mentioned_accounts[0] if mentioned_accounts else ctx["subject_account"]
    target_txn = mentioned_txns[0] if mentioned_txns else ctx["origin_txn_id"]

    tools_executed: List[str] = []
    supporting_txn_ids: List[str] = []
    supporting_accounts: List[str] = []
    uncertainty_notes: List[str] = []
    structured_data: Dict[str, Any] = {}
    answer_parts: List[str] = []

    # 1. Amount threshold search ("show all transactions above X")
    amt_match = _AMOUNT_RE.search(q_clean)
    if amt_match:
        threshold = to_decimal(amt_match.group(1))
        tools_executed.append(f"sql_amount_filter(min_amount={fmt_money(threshold)})")
        tq = db.query(Transaction).filter(Transaction.amount >= float(threshold))
        if target_account:
            tq = tq.filter(
                or_(
                    Transaction.sender_account_id == target_account,
                    Transaction.receiver_account_id == target_account,
                )
            )
        rows = tq.order_by(Transaction.amount.desc()).limit(20).all()
        supporting_txn_ids.extend(t.txn_id for t in rows)
        supporting_accounts.extend(sorted({t.sender_account_id for t in rows} | {t.receiver_account_id for t in rows})[:10])
        total_sum = sum((to_decimal(t.amount) for t in rows), ZERO)
        structured_data["high_value_transactions"] = [
            {
                "txn_id": t.txn_id,
                "sender": t.sender_account_id,
                "receiver": t.receiver_account_id,
                "amount": fmt_money(to_decimal(t.amount)),
                "timestamp": t.timestamp.isoformat(),
                "txn_type": t.txn_type,
            }
            for t in rows
        ]
        scope_label = f"involving {target_account}" if target_account else "across the ledger"
        answer_parts.append(
            f"Found {len(rows)} transaction(s) {scope_label} at or above ₹{fmt_money(threshold)} "
            f"(combined value ₹{fmt_money(total_sum)} across top {len(rows)} rows)."
        )

    # 2. Cross-case overlap ("multiple cases", "cross-case", "shared")
    if any(k in q_lower for k in ("multiple case", "cross-case", "cross case", "other case", "shared account", "recurring")):
        tools_executed.append("cross_case_intelligence")
        cc = analyze_cross_case_intelligence(db, user=user, account_query=mentioned_accounts[0] if mentioned_accounts else None, min_shared_cases=2)
        rec = cc["recurring_accounts"]
        supporting_accounts.extend(r["account_id"] for r in rec[:10])
        structured_data["cross_case"] = {
            "authorized_cases_scanned": cc["authorized_cases_scanned"],
            "restricted_cases_excluded": cc["restricted_cases_excluded"],
            "recurring_accounts": rec[:10],
        }
        if rec:
            top_list = ", ".join(f"{r['account_id']} ({r['case_count']} cases)" for r in rec[:5])
            answer_parts.append(
                f"Across {cc['authorized_cases_scanned']} authorized case(s), {len(rec)} account(s) appear in multiple investigations: {top_list}."
            )
        else:
            answer_parts.append(
                f"Scanned {cc['authorized_cases_scanned']} authorized case(s); no accounts currently appear in 2 or more authorized cases."
            )
        if cc["restricted_cases_excluded"] > 0:
            uncertainty_notes.append(
                f"{cc['restricted_cases_excluded']} case(s) outside your authorization scope were excluded."
            )

    # 3. Circular fund movements ("circular", "cycle", "loop", "round trip")
    if any(k in q_lower for k in ("circular", "cycle", "loop", "round trip", "round-trip")):
        tools_executed.append(f"circular_flow_detector(account={target_account or 'ALL'})")
        cyc = detect_circular_flows(db, account_id=target_account, max_hops=4, window_hours=72, limit=10)
        structured_data["circular_flows"] = cyc["cycles"]
        for c in cyc["cycles"]:
            supporting_txn_ids.extend(t["txn_id"] for t in c["transactions"])
            supporting_accounts.extend(c["accounts_involved"])
        if cyc["total_cycles_detected"] > 0:
            first = cyc["cycles"][0]
            answer_parts.append(
                f"Detected {cyc['total_cycles_detected']} time-ordered circular movement(s). "
                f"Example ({first['cycle_id']}): {' → '.join(first['accounts_involved'])} over {first['duration_hours']}h "
                f"(min leg ₹{first['min_hop_amount']}, total turnover ₹{first['total_transaction_amount']})."
            )
            uncertainty_notes.append(
                "Circular movements are investigative leads and require commercial/refund verification before concluding laundering."
            )
        else:
            answer_parts.append("No time-ordered circular fund movements were detected within the 72-hour analysis window.")

    # 4. Fund flow / intermediaries / traceable paths / highest receivers
    if any(k in q_lower for k in ("where did", "money go", "fund flow", "trace", "intermediar", "highest", "top receiver", "path")):
        if target_txn or target_account:
            try:
                tools_executed.append(f"reconstruct_fund_flow(origin={target_txn or target_account})")
                flow = reconstruct_fund_flow(db, origin_txn_id=target_txn, account_id=target_account, max_hops=4)
                s = flow["summary"]
                structured_data["fund_flow_summary"] = s
                structured_data["terminal_accounts"] = flow["terminal_accounts"][:8]
                structured_data["intermediary_accounts"] = flow["intermediary_accounts"][:10]
                supporting_txn_ids.extend(e["txn_id"] for e in flow["chronological_flow"][:15])
                supporting_accounts.extend(flow["intermediary_accounts"][:10])
                supporting_accounts.extend(t["account_id"] for t in flow["terminal_accounts"][:8])

                top_terms = ", ".join(
                    f"{t['account_id']} (₹{t['attributed_amount']})" for t in flow["terminal_accounts"][:4]
                ) or "none"
                answer_parts.append(
                    f"From originating transfer {flow['origin_transaction']['txn_id']} (₹{s['original_amount']} from "
                    f"{flow['origin_transaction']['sender_account_id']} → {flow['origin_transaction']['receiver_account_id']}), "
                    f"₹{s['traced_downstream_amount']} moved further downstream across {s['intermediary_count']} intermediary account(s) "
                    f"and {s['path_count']} path(s) ({s['split_events_count']} split(s), {s['consolidation_events_count']} consolidation(s)). "
                    f"₹{s['untraced_or_retained_amount']} remained retained or untraced after hop 1. Top attributed destination(s): {top_terms}."
                )
                if s["has_uncertain_attributions"]:
                    uncertainty_notes.append(
                        "One or more hops involved commingled funds or multi-outbound splits; attributed amounts are conservation-bounded analytical estimates, not proven legal ownership."
                    )
            except ValueError as exc:
                uncertainty_notes.append(str(exc))
        elif "highest" in q_lower or "top receiver" in q_lower:
            tools_executed.append("sql_top_receivers")
            txns = db.query(Transaction).limit(5000).all()
            totals: Dict[str, Decimal] = defaultdict(lambda: ZERO)
            for t in txns:
                totals[t.receiver_account_id] += to_decimal(t.amount)
            top = sorted(totals.items(), key=lambda kv: kv[1], reverse=True)[:5]
            supporting_accounts.extend(a for a, _ in top)
            structured_data["top_receivers"] = [{"account_id": a, "total_received": fmt_money(v)} for a, v in top]
            answer_parts.append(
                "Top receiving accounts in the ledger: " + ", ".join(f"{a} (₹{fmt_money(v)})" for a, v in top) + "."
            )

    # 5. Account risk explanation ("why ... high risk", "risk score")
    if any(k in q_lower for k in ("risk", "score", "why")) and target_account:
        try:
            tools_executed.append(f"score_account_risk(account={target_account})")
            risk = score_account_risk(db, target_account)
            structured_data["risk_assessment"] = {
                "account_id": risk["account_id"],
                "risk_score": risk["risk_score"],
                "risk_category": risk["risk_category"],
                "confidence": risk["confidence"],
                "explanation": risk["explanation"],
            }
            supporting_accounts.append(target_account)
            for ind in risk["indicators"]:
                if ind["triggered"]:
                    supporting_txn_ids.extend(ind.get("supporting_txn_ids") or [])
            answer_parts.append(
                f"Account {target_account} scored {risk['risk_score']}/100 ({risk['risk_category']}, confidence {risk['confidence']}, "
                f"data completeness {int(risk['data_completeness'] * 100)}%). {risk['explanation']}"
            )
            uncertainty_notes.append(risk["governance_notice"])
        except ValueError as exc:
            uncertainty_notes.append(str(exc))

    # 6. Case summary / default grounded response
    if any(k in q_lower for k in ("summary", "summarize", "overview", "status")) or not answer_parts:
        if case_obj:
            tools_executed.append(f"case_dossier_lookup(case_id={case_obj.case_id})")
            nar = case_obj.sar_narrative_json or {}
            ver = nar.get("verification") or {}
            rec_rows = db.query(FundRecoveryRecord).filter(FundRecoveryRecord.case_id == case_obj.case_id).all()
            recovered = sum((to_decimal(r.recovered_amount) for r in rec_rows), ZERO)
            frozen = sum((to_decimal(r.frozen_amount) for r in rec_rows), ZERO)
            claims = nar.get("claims") or []
            for c in claims:
                supporting_txn_ids.extend(e for e in (c.get("evidence_ids") or []) if str(e).startswith(("TXN_", "ING_", "API_", "IBM_")))
            if target_account:
                supporting_accounts.append(target_account)
            answer_parts.append(
                f"Case {case_obj.case_id} ({case_obj.title or case_obj.subject_name or 'Investigation'}): "
                f"status={case_obj.status}, filing recommendation={case_obj.filing_decision or 'PENDING'}, "
                f"risk={case_obj.final_risk_band} ({case_obj.final_risk_score}), "
                f"ledger-verified claims={ver.get('verified_claims', 0)}/{ver.get('total_claims', 0)}. "
                f"Recorded recovery status: ₹{fmt_money(frozen)} frozen/lien-marked, ₹{fmt_money(recovered)} actually recovered."
            )
        elif not answer_parts:
            tools_executed.append("ledger_inventory_summary")
            txn_count = db.query(Transaction).count()
            case_count = db.query(InvestigationCase).count()
            answer_parts.append(
                f"The authorized ledger currently holds {txn_count} transactions and {case_count} investigation cases. "
                "Specify a case, account ID (e.g. ACC_0001), or question such as 'Where did the money go?', "
                "'Show transactions above 50000', 'Identify circular flows', or 'Which accounts are in multiple cases?'."
            )

    dedup_txns = list(dict.fromkeys(supporting_txn_ids))[:25]
    dedup_accounts = list(dict.fromkeys(supporting_accounts))[:20]
    dedup_uncertainty = list(dict.fromkeys(uncertainty_notes)) or [
        "All analytical outputs are derived strictly from recorded database rows and require human verification."
    ]
    full_answer = " ".join(answer_parts)

    # Persist scoped conversation turns
    db.add(AssistantMessage(
        case_id=case_id,
        session_id=session_id,
        actor=user.user_id,
        role="user",
        content=q_clean,
    ))
    db.add(AssistantMessage(
        case_id=case_id,
        session_id=session_id,
        actor="SentinelGraph Assistant",
        role="assistant",
        content=full_answer,
        tools_used_json=tools_executed,
        citations_json={"txn_ids": dedup_txns, "accounts": dedup_accounts, "uncertainty_notes": dedup_uncertainty},
    ))
    db.commit()

    return {
        "case_id": case_id,
        "session_id": session_id,
        "question": q_clean,
        "answer": full_answer,
        "tools_executed": tools_executed,
        "supporting_txn_ids": dedup_txns,
        "supporting_accounts": dedup_accounts,
        "uncertainty_notes": dedup_uncertainty,
        "structured_data": structured_data,
    }
