"""
Module F: Dynamic Explainable Account Risk Scoring Engine.

Evaluates strictly behavioral & transactional indicators (zero protected attributes:
no nationality, religion, caste, race, or demographic proxies).
A high risk score is an investigative lead — never proof of criminal activity.
"""
import datetime
from decimal import Decimal
from typing import Any, Dict, List, Optional

from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.db.models import Account, Alert, Customer, InvestigationCase, Transaction
from app.services.money import ZERO, fmt_money, to_decimal
from app.services.round_trip import find_round_trip


DEFAULT_WEIGHTS: Dict[str, float] = {
    "volume_spike": 18.0,
    "frequency_burst": 16.0,
    "rapid_pass_through": 22.0,
    "multi_case_alert_links": 16.0,
    "circular_movement": 14.0,
    "counterparty_asymmetry": 14.0,
}


def _risk_category(score: float) -> str:
    if score >= 80.0:
        return "CRITICAL"
    if score >= 60.0:
        return "HIGH"
    if score >= 35.0:
        return "MEDIUM"
    return "LOW"


def score_account_risk(
    db: Session,
    account_id: str,
    weights: Optional[Dict[str, float]] = None,
) -> Dict[str, Any]:
    """Compute an explainable 0–100 behavioral risk score for a single account."""
    account = db.query(Account).filter(Account.account_id == account_id).first()
    if not account:
        raise ValueError(f"Account '{account_id}' not found.")

    customer = db.query(Customer).filter(Customer.customer_id == account.customer_id).first()
    txns = (
        db.query(Transaction)
        .filter(or_(Transaction.sender_account_id == account_id, Transaction.receiver_account_id == account_id))
        .order_by(Transaction.timestamp.asc())
        .all()
    )

    w = {**DEFAULT_WEIGHTS, **(weights or {})}
    weight_sum = sum(w.values()) or 100.0
    scale = 100.0 / weight_sum

    in_txns = [t for t in txns if t.receiver_account_id == account_id]
    out_txns = [t for t in txns if t.sender_account_id == account_id]
    in_vol = sum((to_decimal(t.amount) for t in in_txns), ZERO)
    out_vol = sum((to_decimal(t.amount) for t in out_txns), ZERO)
    total_vol = in_vol + out_vol

    indicators: List[Dict[str, Any]] = []
    raw_score = 0.0

    # 1. Unusual Transaction Volume
    vol_ratio = min(1.0, float(total_vol) / 500_000.0)
    vol_pts = round(vol_ratio * w["volume_spike"] * scale, 2)
    raw_score += vol_pts
    indicators.append({
        "code": "VOLUME_SPIKE",
        "name": "Transaction volume magnitude",
        "points": vol_pts,
        "max_points": round(w["volume_spike"] * scale, 2),
        "triggered": vol_ratio >= 0.4,
        "detail": f"Total observed volume ₹{fmt_money(total_vol)} across {len(txns)} transaction(s) (in ₹{fmt_money(in_vol)}, out ₹{fmt_money(out_vol)}).",
        "supporting_txn_ids": [t.txn_id for t in sorted(txns, key=lambda x: x.amount, reverse=True)[:5]],
    })

    # 2. Transaction Frequency / Short-Window Burst
    max_24h_burst = 0
    burst_txns: List[str] = []
    for i, t in enumerate(txns):
        end = t.timestamp + datetime.timedelta(hours=24)
        win = [x for x in txns[i:] if x.timestamp <= end]
        if len(win) > max_24h_burst:
            max_24h_burst = len(win)
            burst_txns = [x.txn_id for x in win[:5]]
    freq_ratio = min(1.0, max_24h_burst / 10.0)
    freq_pts = round(freq_ratio * w["frequency_burst"] * scale, 2)
    raw_score += freq_pts
    indicators.append({
        "code": "FREQUENCY_BURST",
        "name": "24-hour transaction velocity",
        "points": freq_pts,
        "max_points": round(w["frequency_burst"] * scale, 2),
        "triggered": max_24h_burst >= 5,
        "detail": f"Peak activity of {max_24h_burst} transaction(s) within a rolling 24-hour window.",
        "supporting_txn_ids": burst_txns,
    })

    # 3. Rapid Fund Movement (Pass-Through within 6 hours)
    rapid_pairs: List[str] = []
    for inc in in_txns:
        for out in out_txns:
            dt_sec = (out.timestamp - inc.timestamp).total_seconds()
            if 0 <= dt_sec <= 6 * 3600:
                rapid_pairs.extend([inc.txn_id, out.txn_id])
                break
    pass_ratio = float(out_vol / in_vol) if in_vol > ZERO else 0.0
    rapid_signal = 0.0
    if rapid_pairs and 0.70 <= pass_ratio <= 1.25:
        rapid_signal = 1.0
    elif rapid_pairs:
        rapid_signal = 0.6
    elif 0.85 <= pass_ratio <= 1.10 and in_vol >= Decimal("50000.00"):
        rapid_signal = 0.5
    rapid_pts = round(rapid_signal * w["rapid_pass_through"] * scale, 2)
    raw_score += rapid_pts
    indicators.append({
        "code": "RAPID_PASS_THROUGH",
        "name": "Rapid pass-through fund movement",
        "points": rapid_pts,
        "max_points": round(w["rapid_pass_through"] * scale, 2),
        "triggered": rapid_signal >= 0.5,
        "detail": f"Outbound-to-inbound ratio {pass_ratio:.2f} with {len(rapid_pairs) // 2} rapid (<6h) inbound→outbound sequence(s).",
        "supporting_txn_ids": list(dict.fromkeys(rapid_pairs))[:6],
    })

    # 4. Connections to Multiple Alerts / Reported Cases
    alerts = db.query(Alert).filter(Alert.entity_id == account_id).all()
    alert_ids = [a.alert_id for a in alerts]
    cases = (
        db.query(InvestigationCase).filter(InvestigationCase.alert_id.in_(alert_ids)).all()
        if alert_ids
        else []
    )
    link_signal = min(1.0, (len(alerts) * 0.4 + len(cases) * 0.5))
    link_pts = round(link_signal * w["multi_case_alert_links"] * scale, 2)
    raw_score += link_pts
    indicators.append({
        "code": "MULTI_CASE_LINKS",
        "name": "Alert and investigation case exposure",
        "points": link_pts,
        "max_points": round(w["multi_case_alert_links"] * scale, 2),
        "triggered": len(alerts) >= 2 or len(cases) >= 1,
        "detail": f"Linked to {len(alerts)} monitoring alert(s) and {len(cases)} investigation case(s).",
        "supporting_txn_ids": [],
        "supporting_alert_ids": alert_ids[:5],
        "supporting_case_ids": [c.case_id for c in cases[:5]],
    })

    # 5. Circular Transaction Involvement
    cycle_txns = find_round_trip(db, account_id) if len(txns) >= 2 else None
    cyc_pts = round((1.0 if cycle_txns else 0.0) * w["circular_movement"] * scale, 2)
    raw_score += cyc_pts
    indicators.append({
        "code": "CIRCULAR_FLOW",
        "name": "Time-ordered circular movement",
        "points": cyc_pts,
        "max_points": round(w["circular_movement"] * scale, 2),
        "triggered": bool(cycle_txns),
        "detail": (
            f"Time-ordered round trip identified across {len(cycle_txns)} legs."
            if cycle_txns
            else "No time-ordered circular transfer loop observed within 72h."
        ),
        "supporting_txn_ids": cycle_txns or [],
    })

    # 6. Counterparty Fan-In / Fan-Out & Amount Asymmetry
    distinct_senders = {t.sender_account_id for t in in_txns if t.sender_account_id != account_id}
    distinct_receivers = {t.receiver_account_id for t in out_txns if t.receiver_account_id != account_id}
    fan_count = max(len(distinct_senders), len(distinct_receivers))
    fan_signal = min(1.0, fan_count / 8.0)
    fan_pts = round(fan_signal * w["counterparty_asymmetry"] * scale, 2)
    raw_score += fan_pts
    indicators.append({
        "code": "COUNTERPARTY_FAN",
        "name": "Counterparty dispersion / aggregation",
        "points": fan_pts,
        "max_points": round(w["counterparty_asymmetry"] * scale, 2),
        "triggered": fan_count >= 5,
        "detail": f"{len(distinct_senders)} distinct inbound sender(s) and {len(distinct_receivers)} distinct outbound receiver(s).",
        "supporting_txn_ids": [t.txn_id for t in (in_txns if len(distinct_senders) >= len(distinct_receivers) else out_txns)[:5]],
    })

    final_score = round(min(100.0, max(0.0, raw_score)), 1)
    category = _risk_category(final_score)

    # Confidence & Data Completeness (independent of risk score)
    completeness_checks = {
        "has_transactions": len(txns) > 0,
        "sufficient_history_5_plus_txns": len(txns) >= 5,
        "kyc_profile_present": customer is not None and bool(customer.occupation),
        "account_open_date_known": account.opened_at is not None,
    }
    completeness_score = round(sum(1 for v in completeness_checks.values() if v) / len(completeness_checks), 2)
    confidence = "HIGH" if completeness_score >= 0.75 else ("MEDIUM" if completeness_score >= 0.5 else "LOW")

    triggered_names = [ind["name"] for ind in indicators if ind["triggered"]]
    explanation = (
        f"Score {final_score}/100 ({category}) driven by: {', '.join(triggered_names)}."
        if triggered_names
        else f"Score {final_score}/100 ({category}): no elevated behavioral indicators crossed alert thresholds."
    )

    return {
        "account_id": account_id,
        "customer_id": account.customer_id,
        "holder_name": customer.full_name if customer else account_id,
        "risk_score": final_score,
        "risk_category": category,
        "confidence": confidence,
        "data_completeness": completeness_score,
        "completeness_checks": completeness_checks,
        "explanation": explanation,
        "indicators": indicators,
        "weights_applied": w,
        "governance_notice": (
            "Behavioral lead only — excludes all protected demographic attributes and does not constitute proof of wrongdoing."
        ),
    }


def score_risk_leaderboard(
    db: Session,
    limit: int = 25,
    weights: Optional[Dict[str, float]] = None,
) -> Dict[str, Any]:
    """Score top active accounts and return an explainable prioritized leaderboard."""
    # Prioritize accounts with alerts or highest transaction counts
    alerted_ids = [r[0] for r in db.query(Alert.entity_id).distinct().limit(40).all()]
    extra_ids = [r[0] for r in db.query(Account.account_id).limit(40).all()]
    candidates = list(dict.fromkeys(alerted_ids + extra_ids))[:45]

    scored = []
    for acc_id in candidates:
        try:
            scored.append(score_account_risk(db, acc_id, weights=weights))
        except ValueError:
            continue
    scored.sort(key=lambda x: x["risk_score"], reverse=True)
    return {
        "accounts_evaluated": len(scored),
        "leaderboard": scored[:limit],
        "weights_applied": {**DEFAULT_WEIGHTS, **(weights or {})},
    }
