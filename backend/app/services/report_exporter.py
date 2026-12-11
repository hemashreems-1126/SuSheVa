"""
Modules K & P:
  - Reproducible 15-Section Investigation Report Generator (PDF, CSV, Excel .xlsx, JSON)
  - AML & FIU-Related Internal Workflow Support (clearly NOT an official FIU-IND submission tool)
"""
import csv
import datetime
import io
import json
from typing import Any, Dict, List, Tuple

from fpdf import FPDF, XPos, YPos
from openpyxl import Workbook
from sqlalchemy.orm import Session

from app.agents.auditing import verify_chain
from app.db.models import AuditLog, CaseComment, CaseTask, FundRecoveryRecord, InvestigationCase
from app.security import UserContext, assert_case_access
from app.services.cross_case import analyze_cross_case_intelligence
from app.services.fund_flow import reconstruct_fund_flow
from app.services.money import ZERO, fmt_money, to_decimal
from app.services.network_discovery import detect_circular_flows
from app.services.risk_engine import score_account_risk


FIU_WORKFLOW_STATES = {"NOT_STARTED", "DRAFT", "INTERNAL_REVIEW", "PO_APPROVED", "EXPORTED_FOR_FILING"}


def _safe_latin1(text: Any) -> str:
    """Sanitize text for core Helvetica PDF font (replace ₹ with INR for crisp rendering)."""
    s = str(text or "").replace("₹", "INR ").replace("→", "->").replace("—", "-").replace("–", "-").replace("·", "|").replace("✓", "[OK]").replace("✕", "[X]")
    return s.encode("latin-1", errors="replace").decode("latin-1")


def build_case_dossier(db: Session, case_id: str, user: UserContext) -> Dict[str, Any]:
    """Assemble a complete, reproducible 15-section forensic investigation report."""
    case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == case_id).first()
    if not case_obj:
        raise ValueError(f"Investigation case '{case_id}' not found.")
    assert_case_access(user, case_id, case_obj.allowed_roles_json)

    nar = case_obj.sar_narrative_json or {}
    subject_accounts = list(nar.get("subject_accounts") or [])
    if not subject_accounts and case_obj.alert and case_obj.alert.entity_id:
        subject_accounts = [case_obj.alert.entity_id]
    primary_account = subject_accounts[0] if subject_accounts else None

    # Reconstruct fund flow where available
    fund_flow = None
    if case_obj.origin_txn_id or primary_account:
        try:
            fund_flow = reconstruct_fund_flow(
                db, origin_txn_id=case_obj.origin_txn_id, account_id=primary_account, max_hops=4
            )
        except ValueError:
            fund_flow = None

    # Dynamic account risk
    account_risk = None
    if primary_account:
        try:
            account_risk = score_account_risk(db, primary_account)
        except ValueError:
            account_risk = None

    # Circular flow check
    cycles = (
        detect_circular_flows(db, account_id=primary_account, max_hops=4, window_hours=72, limit=5)
        if primary_account
        else {"total_cycles_detected": 0, "cycles": []}
    )

    # Cross-case links scoped to authorized user
    cross_case = analyze_cross_case_intelligence(db, user=user, account_query=primary_account, min_shared_cases=1)

    # Recovery records (strictly separate statuses)
    rec_rows = db.query(FundRecoveryRecord).filter(FundRecoveryRecord.case_id == case_id).all()
    rec_totals = {
        "reported_amount": fmt_money(sum((to_decimal(r.reported_amount) for r in rec_rows), ZERO)),
        "identified_amount": fmt_money(sum((to_decimal(r.identified_amount) for r in rec_rows), ZERO)),
        "traced_amount": fmt_money(sum((to_decimal(r.traced_amount) for r in rec_rows), ZERO)),
        "notified_amount": fmt_money(sum((to_decimal(r.notified_amount) for r in rec_rows), ZERO)),
        "bank_action_amount": fmt_money(sum((to_decimal(r.bank_action_amount) for r in rec_rows), ZERO)),
        "frozen_amount": fmt_money(sum((to_decimal(r.frozen_amount) for r in rec_rows), ZERO)),
        "recovered_amount": fmt_money(sum((to_decimal(r.recovered_amount) for r in rec_rows), ZERO)),
        "untraced_amount": fmt_money(sum((to_decimal(r.untraced_amount) for r in rec_rows), ZERO)),
    }

    comments = db.query(CaseComment).filter(CaseComment.case_id == case_id).order_by(CaseComment.created_at.asc()).all()
    tasks = db.query(CaseTask).filter(CaseTask.case_id == case_id).order_by(CaseTask.created_at.asc()).all()
    audit_logs = db.query(AuditLog).filter(AuditLog.case_id == case_id).order_by(AuditLog.id.asc()).all()
    chain_info = verify_chain(audit_logs) if audit_logs else {"valid": True, "entries": 0, "head_hash": None}

    reported_loss = case_obj.reported_loss_amount or (
        fund_flow["summary"]["original_amount"] if fund_flow else rec_totals["reported_amount"]
    )
    traceable_amount = fund_flow["summary"]["traced_downstream_amount"] if fund_flow else rec_totals["traced_amount"]
    untraced_amount = fund_flow["summary"]["untraced_or_retained_amount"] if fund_flow else rec_totals["untraced_amount"]

    supporting_txns: List[str] = []
    if fund_flow:
        supporting_txns.extend(e["txn_id"] for e in fund_flow["chronological_flow"])
    for c in nar.get("claims") or []:
        supporting_txns.extend(e for e in (c.get("evidence_ids") or []) if str(e).startswith(("TXN_", "ING_", "API_", "IBM_")))
    supporting_txns = list(dict.fromkeys(supporting_txns))

    limitations = [
        "Machine-generated indicators, fund-flow attributions, and risk scores are analytical leads requiring human investigator verification.",
        "Where intermediary accounts contain commingled credits or multiple outgoing transfers, attribution is conservation-bounded and not legal proof of fund ownership.",
        "Traced amounts represent observed ledger transfers and must never be treated as frozen or recovered funds.",
        "SentinelGraph AI is internal workflow-support software for Susheva Bank compliance review—it is NOT an official FIU-IND direct submission portal.",
    ]

    return {
        "generated_at": datetime.datetime.utcnow().isoformat() + "Z",
        "generated_by": user.user_id,
        "institution": "Susheva Bank",
        "audit_chain_verification": chain_info,
        "fiu_workflow_status": case_obj.fiu_workflow_status or "DRAFT",
        "disclaimer": (
            "ANALYTICAL LEAD — REQUIRES HUMAN VERIFICATION. Internal compliance review dossier; "
            "not an official FIU-IND submission or legal determination."
        ),
        "sections": {
            "1_case_overview": {
                "case_id": case_obj.case_id,
                "title": case_obj.title or case_obj.subject_name or case_obj.case_id,
                "alert_id": case_obj.alert_id,
                "complaint_ref": case_obj.complaint_ref,
                "status": case_obj.status,
                "priority": case_obj.priority or case_obj.final_risk_band,
                "assigned_to": case_obj.assigned_to or "Unassigned",
                "filing_decision": case_obj.filing_decision or "PENDING",
                "filing_tier": case_obj.filing_tier,
                "created_at": case_obj.created_at.isoformat() if case_obj.created_at else None,
            },
            "2_reported_fraud_amount": {
                "currency": "INR",
                "amount": reported_loss,
            },
            "3_originating_transaction": fund_flow["origin_transaction"] if fund_flow else None,
            "4_reconstruction_methodology": (
                fund_flow["methodology_disclaimer"]
                if fund_flow
                else "No multi-hop flow reconstruction available for this case."
            ),
            "5_intermediary_accounts": fund_flow["intermediary_accounts"] if fund_flow else [],
            "6_transaction_flow": fund_flow["chronological_flow"][:50] if fund_flow else [],
            "7_suspicious_patterns": {
                "grounds_of_suspicion": nar.get("grounds_of_suspicion") or [],
                "circular_flows_detected": cycles["total_cycles_detected"],
                "circular_flows": cycles["cycles"],
            },
            "8_risk_assessment": {
                "case_risk_score": case_obj.final_risk_score,
                "case_risk_band": case_obj.final_risk_band,
                "dynamic_account_risk": account_risk,
            },
            "9_cross_case_relationships": {
                "authorized_cases_scanned": cross_case["authorized_cases_scanned"],
                "restricted_cases_excluded": cross_case["restricted_cases_excluded"],
                "recurring_accounts": cross_case["recurring_accounts"][:10],
            },
            "10_traceable_amount": {"currency": "INR", "amount": traceable_amount},
            "11_untraced_amount": {"currency": "INR", "amount": untraced_amount},
            "12_recovery_status": {
                "totals": rec_totals,
                "records_count": len(rec_rows),
            },
            "13_supporting_transaction_references": supporting_txns,
            "14_limitations_and_uncertainty": limitations,
            "15_investigator_observations": [
                {
                    "author": c.author,
                    "role": c.author_role,
                    "type": c.comment_type,
                    "body": c.body,
                    "timestamp": c.created_at.isoformat(),
                }
                for c in comments
            ],
            "follow_up_tasks": [
                {"title": t.title, "status": t.status, "assigned_to": t.assigned_to, "priority": t.priority}
                for t in tasks
            ],
        },
    }


def export_dossier(dossier: Dict[str, Any], fmt: str) -> Tuple[bytes, str, str]:
    """Serialize a 15-section dossier into PDF, CSV, XLSX, or JSON."""
    fmt_lower = fmt.lower().strip()
    case_id = dossier["sections"]["1_case_overview"]["case_id"]

    if fmt_lower == "json":
        data = json.dumps(dossier, indent=2, default=str).encode("utf-8")
        return data, "application/json", f"SUSHEVA_DOSSIER_{case_id}.json"

    if fmt_lower == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(["Section", "Field", "Value"])
        ov = dossier["sections"]["1_case_overview"]
        for k, v in ov.items():
            writer.writerow(["1_Case_Overview", k, v])
        writer.writerow(["2_Reported_Loss", "amount_inr", dossier["sections"]["2_reported_fraud_amount"]["amount"]])
        writer.writerow(["10_Traceable", "amount_inr", dossier["sections"]["10_traceable_amount"]["amount"]])
        writer.writerow(["11_Untraced", "amount_inr", dossier["sections"]["11_untraced_amount"]["amount"]])
        for k, v in dossier["sections"]["12_recovery_status"]["totals"].items():
            writer.writerow(["12_Recovery_Status", k, v])
        writer.writerow([])
        writer.writerow(["Transaction_ID", "Hop", "Sender", "Receiver", "Txn_Amount_INR", "Attributed_INR", "Method", "Uncertain", "Timestamp"])
        for ev in dossier["sections"]["6_transaction_flow"]:
            writer.writerow([
                ev["txn_id"], ev["hop"], ev["sender_account_id"], ev["receiver_account_id"],
                ev["txn_amount"], ev["attributed_amount"], ev["attribution_method"],
                ev["is_uncertain"], ev["timestamp"],
            ])
        return buf.getvalue().encode("utf-8"), "text/csv", f"SUSHEVA_DOSSIER_{case_id}.csv"

    if fmt_lower == "xlsx":
        wb = Workbook()
        ws_ov = wb.active
        ws_ov.title = "Case Overview"
        ws_ov.append(["Susheva Bank — SentinelGraph AI Investigation Dossier"])
        ws_ov.append(["Disclaimer", dossier["disclaimer"]])
        ws_ov.append(["Generated At", dossier["generated_at"]])
        ws_ov.append(["Generated By", dossier["generated_by"]])
        ws_ov.append(["Audit Chain Valid", str(dossier["audit_chain_verification"].get("valid"))])
        ws_ov.append([])
        for k, v in dossier["sections"]["1_case_overview"].items():
            ws_ov.append([k, str(v or "")])
        ws_ov.append(["Reported Fraud Amount (INR)", dossier["sections"]["2_reported_fraud_amount"]["amount"]])
        ws_ov.append(["Traceable Amount (INR)", dossier["sections"]["10_traceable_amount"]["amount"]])
        ws_ov.append(["Untraced Amount (INR)", dossier["sections"]["11_untraced_amount"]["amount"]])

        ws_flow = wb.create_sheet("Fund Flow")
        ws_flow.append(["Txn ID", "Hop", "Sender", "Receiver", "Txn Amount (INR)", "Attributed (INR)", "Method", "Confidence", "Uncertain", "Timestamp"])
        for ev in dossier["sections"]["6_transaction_flow"]:
            ws_flow.append([
                ev["txn_id"], ev["hop"], ev["sender_account_id"], ev["receiver_account_id"],
                ev["txn_amount"], ev["attributed_amount"], ev["attribution_method"],
                ev["confidence_level"], str(ev["is_uncertain"]), ev["timestamp"],
            ])

        ws_rec = wb.create_sheet("Recovery & Observations")
        ws_rec.append(["Recovery Metric", "Amount (INR)"])
        for k, v in dossier["sections"]["12_recovery_status"]["totals"].items():
            ws_rec.append([k, v])
        ws_rec.append([])
        ws_rec.append(["Author", "Type", "Observation", "Timestamp"])
        for obs in dossier["sections"]["15_investigator_observations"]:
            ws_rec.append([obs["author"], obs["type"], obs["body"], obs["timestamp"]])

        out = io.BytesIO()
        wb.save(out)
        return (
            out.getvalue(),
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            f"SUSHEVA_DOSSIER_{case_id}.xlsx",
        )

    if fmt_lower == "pdf":
        pdf = FPDF()
        pdf.set_auto_page_break(auto=True, margin=14)
        pdf.add_page()
        w = pdf.epw
        pdf.set_font("Helvetica", "B", 14)
        pdf.cell(w, 9, _safe_latin1(f"SUSHEVA BANK - INVESTIGATION DOSSIER ({case_id})"), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        pdf.set_font("Helvetica", "", 8)
        pdf.multi_cell(w, 4.5, _safe_latin1(dossier["disclaimer"]), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        pdf.ln(3)

        def section_heading(title: str):
            pdf.set_x(pdf.l_margin)
            pdf.set_font("Helvetica", "B", 10)
            pdf.cell(w, 6.5, _safe_latin1(title), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
            pdf.set_font("Helvetica", "", 9)

        def write_body(text: str, h: float = 5.0):
            pdf.set_x(pdf.l_margin)
            pdf.multi_cell(w, h, _safe_latin1(text), new_x=XPos.LMARGIN, new_y=YPos.NEXT)

        sec = dossier["sections"]
        ov = sec["1_case_overview"]
        section_heading("1. Case Overview")
        write_body(
            f"Case ID: {ov['case_id']} | Alert: {ov['alert_id'] or 'Manual'} | Priority: {ov['priority']} | "
            f"Status: {ov['status']} | Assigned: {ov['assigned_to']} | Filing: {ov['filing_decision']} | "
            f"FIU Workflow: {dossier['fiu_workflow_status']}"
        )
        pdf.ln(2)

        section_heading("2. Financial Summary (Exact Decimal INR)")
        rec_t = sec["12_recovery_status"]["totals"]
        write_body(
            f"Reported Fraud: INR {sec['2_reported_fraud_amount']['amount']} | "
            f"Traceable Downstream: INR {sec['10_traceable_amount']['amount']} | "
            f"Untraced / Retained: INR {sec['11_untraced_amount']['amount']}\n"
            f"Frozen/Lien-Marked: INR {rec_t['frozen_amount']} | Actually Recovered: INR {rec_t['recovered_amount']}"
        )
        pdf.ln(2)

        section_heading("3. Originating Transaction & Intermediaries")
        orig = sec["3_originating_transaction"]
        if orig:
            write_body(
                f"Origin Txn: {orig['txn_id']} ({orig['sender_account_id']} -> {orig['receiver_account_id']}) "
                f"INR {orig['amount']} at {orig['timestamp']}"
            )
        write_body(
            f"Intermediary Accounts ({len(sec['5_intermediary_accounts'])}): {', '.join(sec['5_intermediary_accounts'][:12]) or 'None'}"
        )
        pdf.ln(2)

        section_heading("4. Reconstructed Fund Flow (Top 15 Hops)")
        for ev in sec["6_transaction_flow"][:15]:
            write_body(
                f"[Hop {ev['hop']}] {ev['txn_id']}: {ev['sender_account_id']} -> {ev['receiver_account_id']} | "
                f"INR {ev['attributed_amount']} ({ev['attribution_method']})",
                h=4.5,
            )
        pdf.ln(2)

        section_heading("5. Risk Assessment & Suspicious Patterns")
        ra = sec["8_risk_assessment"]
        dyn = ra.get("dynamic_account_risk")
        write_body(
            f"Case Score: {ra['case_risk_score']} ({ra['case_risk_band']}) | "
            f"Dynamic Account Risk: {dyn['risk_score'] if dyn else 'N/A'} ({dyn['risk_category'] if dyn else 'N/A'}) | "
            f"Circular Flows Detected: {sec['7_suspicious_patterns']['circular_flows_detected']}"
        )
        pdf.ln(2)

        section_heading("6. Limitations, Uncertainty & Governance")
        for lim in sec["14_limitations_and_uncertainty"]:
            write_body(f"- {lim}", h=4.5)
        pdf.ln(2)

        section_heading("7. Audit Chain & Investigator Observations")
        write_body(
            f"Audit Chain Valid: {dossier['audit_chain_verification'].get('valid')} | "
            f"Entries: {dossier['audit_chain_verification'].get('entries')} | "
            f"Head Hash: {dossier['audit_chain_verification'].get('head_hash') or 'N/A'}",
            h=4.5,
        )
        for obs in sec["15_investigator_observations"][:8]:
            write_body(f"[{obs['type']}] {obs['author']}: {obs['body']}", h=4.5)

        pdf_bytes = bytes(pdf.output())
        return pdf_bytes, "application/pdf", f"SUSHEVA_DOSSIER_{case_id}.pdf"

    raise ValueError(f"Unsupported export format '{fmt}'. Choose pdf, csv, xlsx, or json.")
