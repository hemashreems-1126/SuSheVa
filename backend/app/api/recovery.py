"""Module N API: Fund Recovery Monitoring (`/api/recovery/*`).

Strictly separates every recovery stage using exact Decimal arithmetic:
  Reported -> Identified -> Traced -> Institution Notified -> Confirmed Bank Action ->
  Frozen / Lien-Marked -> Actually Recovered (vs. Untraced).
Never treats a traced amount as a frozen or recovered amount.
"""
import datetime
import uuid
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.agents.auditing import GENESIS_HASH, entry_hash
from app.db.models import AuditLog, FundRecoveryEvent, FundRecoveryRecord, InvestigationCase
from app.db.session import get_db
from app.security import UserContext, assert_case_access, get_user_context, require_write_access
from app.services.money import ZERO, fmt_money, to_decimal

router = APIRouter(prefix="/recovery", tags=["Fund Recovery Monitoring"])

RECOVERY_STATUSES = {
    "REPORTED",
    "IDENTIFIED_IN_LEDGER",
    "TRACED",
    "INSTITUTION_NOTIFIED",
    "BANK_ACTION_CONFIRMED",
    "FROZEN_LIEN_MARKED",
    "PARTIALLY_RECOVERED",
    "RECOVERED",
    "UNTRACED",
}


class CreateRecoveryRequest(BaseModel):
    txn_id: Optional[str] = None
    account_id: Optional[str] = None
    institution_name: str = Field(default="Susheva Bank")
    reported_amount: str = Field(default="0.00")
    identified_amount: str = Field(default="0.00")
    traced_amount: str = Field(default="0.00")
    notified_amount: str = Field(default="0.00")
    bank_action_amount: str = Field(default="0.00")
    frozen_amount: str = Field(default="0.00")
    recovered_amount: str = Field(default="0.00")
    status: str = Field(default="TRACED")
    bank_reference: Optional[str] = None
    notes: Optional[str] = None


class UpdateRecoveryRequest(BaseModel):
    identified_amount: Optional[str] = None
    traced_amount: Optional[str] = None
    notified_amount: Optional[str] = None
    bank_action_amount: Optional[str] = None
    frozen_amount: Optional[str] = None
    recovered_amount: Optional[str] = None
    status: Optional[str] = None
    bank_reference: Optional[str] = None
    notes: Optional[str] = None


def _compute_untraced(reported: str, traced: str) -> str:
    rep = to_decimal(reported)
    trc = to_decimal(traced)
    return fmt_money(max(ZERO, rep - trc))


def _serialize_record(r: FundRecoveryRecord) -> dict:
    return {
        "recovery_id": r.recovery_id,
        "case_id": r.case_id,
        "txn_id": r.txn_id,
        "account_id": r.account_id,
        "institution_name": r.institution_name,
        "reported_amount": fmt_money(to_decimal(r.reported_amount)),
        "identified_amount": fmt_money(to_decimal(r.identified_amount)),
        "traced_amount": fmt_money(to_decimal(r.traced_amount)),
        "notified_amount": fmt_money(to_decimal(r.notified_amount)),
        "bank_action_amount": fmt_money(to_decimal(r.bank_action_amount)),
        "frozen_amount": fmt_money(to_decimal(r.frozen_amount)),
        "recovered_amount": fmt_money(to_decimal(r.recovered_amount)),
        "untraced_amount": fmt_money(to_decimal(r.untraced_amount)),
        "status": r.status,
        "bank_reference": r.bank_reference,
        "notes": r.notes,
        "updated_by": r.updated_by,
        "updated_at": r.updated_at.isoformat() if r.updated_at else None,
        "events": [
            {
                "id": e.id,
                "previous_status": e.previous_status,
                "new_status": e.new_status,
                "amount_delta": e.amount_delta,
                "actor": e.actor,
                "notes": e.notes,
                "timestamp": e.timestamp.isoformat() if e.timestamp else None,
            }
            for e in sorted(r.events or [], key=lambda x: x.id, reverse=True)
        ],
    }


@router.get("")
def get_recovery_portfolio_summary(
    db: Session = Depends(get_db),
    user: UserContext = Depends(get_user_context),
):
    rows = db.query(FundRecoveryRecord).order_by(FundRecoveryRecord.updated_at.desc()).all()
    authorized = [r for r in rows if user.can_access_case(r.case_id)]

    totals = {
        "reported_amount": fmt_money(sum((to_decimal(r.reported_amount) for r in authorized), ZERO)),
        "identified_amount": fmt_money(sum((to_decimal(r.identified_amount) for r in authorized), ZERO)),
        "traced_amount": fmt_money(sum((to_decimal(r.traced_amount) for r in authorized), ZERO)),
        "notified_amount": fmt_money(sum((to_decimal(r.notified_amount) for r in authorized), ZERO)),
        "bank_action_amount": fmt_money(sum((to_decimal(r.bank_action_amount) for r in authorized), ZERO)),
        "frozen_amount": fmt_money(sum((to_decimal(r.frozen_amount) for r in authorized), ZERO)),
        "recovered_amount": fmt_money(sum((to_decimal(r.recovered_amount) for r in authorized), ZERO)),
        "untraced_amount": fmt_money(sum((to_decimal(r.untraced_amount) for r in authorized), ZERO)),
    }
    return {
        "records_count": len(authorized),
        "totals": totals,
        "governance_notice": (
            "Each recovery stage is tracked independently using exact Decimal arithmetic. "
            "Traced funds are never counted as frozen or recovered until confirmed by institution action."
        ),
        "records": [_serialize_record(r) for r in authorized],
    }


@router.get("/{case_id}")
def get_case_recovery(
    case_id: str,
    db: Session = Depends(get_db),
    user: UserContext = Depends(get_user_context),
):
    case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == case_id).first()
    if not case_obj:
        raise HTTPException(status_code=404, detail="Investigation case not found.")
    assert_case_access(user, case_id, case_obj.allowed_roles_json)

    rows = db.query(FundRecoveryRecord).filter(FundRecoveryRecord.case_id == case_id).order_by(FundRecoveryRecord.updated_at.desc()).all()
    totals = {
        "reported_amount": fmt_money(sum((to_decimal(r.reported_amount) for r in rows), ZERO)),
        "identified_amount": fmt_money(sum((to_decimal(r.identified_amount) for r in rows), ZERO)),
        "traced_amount": fmt_money(sum((to_decimal(r.traced_amount) for r in rows), ZERO)),
        "notified_amount": fmt_money(sum((to_decimal(r.notified_amount) for r in rows), ZERO)),
        "bank_action_amount": fmt_money(sum((to_decimal(r.bank_action_amount) for r in rows), ZERO)),
        "frozen_amount": fmt_money(sum((to_decimal(r.frozen_amount) for r in rows), ZERO)),
        "recovered_amount": fmt_money(sum((to_decimal(r.recovered_amount) for r in rows), ZERO)),
        "untraced_amount": fmt_money(sum((to_decimal(r.untraced_amount) for r in rows), ZERO)),
    }
    return {"case_id": case_id, "totals": totals, "records": [_serialize_record(r) for r in rows]}


@router.post("/{case_id}")
def create_recovery_record(
    case_id: str,
    req: CreateRecoveryRequest,
    db: Session = Depends(get_db),
    user: UserContext = Depends(require_write_access),
):
    case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == case_id).first()
    if not case_obj:
        raise HTTPException(status_code=404, detail="Investigation case not found.")
    assert_case_access(user, case_id, case_obj.allowed_roles_json)

    status = req.status.strip().upper()
    if status not in RECOVERY_STATUSES:
        raise HTTPException(status_code=400, detail=f"Invalid recovery status '{status}'.")

    rep = to_decimal(req.reported_amount)
    trc = to_decimal(req.traced_amount)
    frz = to_decimal(req.frozen_amount)
    rec = to_decimal(req.recovered_amount)
    if rec > rep and rep > ZERO:
        raise HTTPException(status_code=400, detail="Recovered amount cannot exceed reported amount.")

    rec_id = f"REC_{uuid.uuid4().hex[:8].upper()}"
    record = FundRecoveryRecord(
        recovery_id=rec_id,
        case_id=case_id,
        txn_id=(req.txn_id or "").strip() or None,
        account_id=(req.account_id or "").strip() or None,
        institution_name=req.institution_name.strip() or "Susheva Bank",
        reported_amount=fmt_money(rep),
        identified_amount=fmt_money(to_decimal(req.identified_amount)),
        traced_amount=fmt_money(trc),
        notified_amount=fmt_money(to_decimal(req.notified_amount)),
        bank_action_amount=fmt_money(to_decimal(req.bank_action_amount)),
        frozen_amount=fmt_money(frz),
        recovered_amount=fmt_money(rec),
        untraced_amount=_compute_untraced(fmt_money(rep), fmt_money(trc)),
        status=status,
        bank_reference=(req.bank_reference or "").strip() or None,
        notes=(req.notes or "").strip() or None,
        updated_by=user.user_id,
    )
    db.add(record)
    db.add(FundRecoveryEvent(
        recovery_id=rec_id,
        previous_status=None,
        new_status=status,
        amount_delta=fmt_money(rec if rec > ZERO else (frz if frz > ZERO else trc)),
        actor=user.user_id,
        notes=record.notes or "Created fund recovery tracking record.",
    ))

    # Hash-chained audit entry
    last = db.query(AuditLog).filter(AuditLog.case_id == case_id).order_by(AuditLog.id.desc()).first()
    prev_hash = last.verification_hash if last else GENESIS_HASH
    actor = f"ComplianceOfficer ({user.user_id})"
    action = "RECOVERY_RECORD_CREATED"
    ts = datetime.datetime.utcnow()
    payload = {"recovery_id": rec_id, "status": status, "reported": record.reported_amount, "traced": record.traced_amount, "frozen": record.frozen_amount, "recovered": record.recovered_amount}
    db.add(AuditLog(
        case_id=case_id,
        alert_id=case_obj.alert_id,
        actor=actor,
        action_type=action,
        description=f"Opened recovery tracker {rec_id} ({status}): reported ₹{record.reported_amount}, traced ₹{record.traced_amount}, recovered ₹{record.recovered_amount}.",
        input_payload={"case_id": case_id},
        output_payload=payload,
        execution_time_ms=0.0,
        verification_hash=entry_hash(actor, action, ts, payload, prev_hash),
        prev_hash=prev_hash,
        timestamp=ts,
    ))
    db.commit()
    db.refresh(record)
    return _serialize_record(record)


@router.patch("/record/{recovery_id}")
def update_recovery_record(
    recovery_id: str,
    req: UpdateRecoveryRequest,
    db: Session = Depends(get_db),
    user: UserContext = Depends(require_write_access),
):
    record = db.query(FundRecoveryRecord).filter(FundRecoveryRecord.recovery_id == recovery_id).first()
    if not record:
        raise HTTPException(status_code=404, detail="Recovery record not found.")
    case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == record.case_id).first()
    if case_obj:
        assert_case_access(user, record.case_id, case_obj.allowed_roles_json)

    prev_status = record.status
    prev_recovered = to_decimal(record.recovered_amount)

    for field_name in ("identified_amount", "traced_amount", "notified_amount", "bank_action_amount", "frozen_amount", "recovered_amount"):
        val = getattr(req, field_name)
        if val is not None:
            setattr(record, field_name, fmt_money(to_decimal(val)))

    if req.status:
        new_status = req.status.strip().upper()
        if new_status not in RECOVERY_STATUSES:
            raise HTTPException(status_code=400, detail=f"Invalid recovery status '{new_status}'.")
        record.status = new_status

    rep = to_decimal(record.reported_amount)
    rec = to_decimal(record.recovered_amount)
    if rec > rep and rep > ZERO:
        raise HTTPException(status_code=400, detail="Recovered amount cannot exceed reported amount.")

    record.untraced_amount = _compute_untraced(record.reported_amount, record.traced_amount)
    if req.bank_reference is not None:
        record.bank_reference = req.bank_reference.strip() or None
    if req.notes is not None:
        record.notes = req.notes.strip() or None
    record.updated_by = user.user_id
    record.updated_at = datetime.datetime.utcnow()

    delta = to_decimal(rec - prev_recovered)
    db.add(FundRecoveryEvent(
        recovery_id=recovery_id,
        previous_status=prev_status,
        new_status=record.status,
        amount_delta=fmt_money(delta),
        actor=user.user_id,
        notes=req.notes or f"Updated recovery record ({prev_status} -> {record.status}).",
    ))

    if case_obj:
        last = db.query(AuditLog).filter(AuditLog.case_id == case_obj.case_id).order_by(AuditLog.id.desc()).first()
        prev_hash = last.verification_hash if last else GENESIS_HASH
        actor = f"ComplianceOfficer ({user.user_id})"
        action = "RECOVERY_UPDATED"
        ts = datetime.datetime.utcnow()
        payload = {"recovery_id": recovery_id, "previous_status": prev_status, "new_status": record.status, "frozen": record.frozen_amount, "recovered": record.recovered_amount}
        db.add(AuditLog(
            case_id=case_obj.case_id,
            alert_id=case_obj.alert_id,
            actor=actor,
            action_type=action,
            description=f"Updated recovery {recovery_id}: {prev_status} -> {record.status} (frozen ₹{record.frozen_amount}, recovered ₹{record.recovered_amount}).",
            input_payload={"previous_status": prev_status},
            output_payload=payload,
            execution_time_ms=0.0,
            verification_hash=entry_hash(actor, action, ts, payload, prev_hash),
            prev_hash=prev_hash,
            timestamp=ts,
        ))

    db.commit()
    db.refresh(record)
    return _serialize_record(record)
