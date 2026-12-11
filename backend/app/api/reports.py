"""Modules K & P API: Reproducible Investigation Reports & Internal AML/FIU Workflow Support."""
import datetime

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.agents.auditing import GENESIS_HASH, entry_hash
from app.db.models import AuditLog, InvestigationCase
from app.db.session import get_db
from app.security import UserContext, assert_case_access, get_user_context, require_write_access
from app.services.report_exporter import FIU_WORKFLOW_STATES, build_case_dossier, export_dossier

router = APIRouter(prefix="/reports", tags=["Reports & AML Workflow"])


class FiuWorkflowUpdate(BaseModel):
    status: str = Field(..., description="NOT_STARTED, DRAFT, INTERNAL_REVIEW, PO_APPROVED, EXPORTED_FOR_FILING")
    notes: str = Field(default="")


@router.get("/{case_id}/dossier")
def get_case_dossier(
    case_id: str,
    db: Session = Depends(get_db),
    user: UserContext = Depends(get_user_context),
):
    try:
        return build_case_dossier(db, case_id, user)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/{case_id}/export")
def download_case_report(
    case_id: str,
    format: str = Query(default="pdf", description="pdf, csv, xlsx, or json"),
    db: Session = Depends(get_db),
    user: UserContext = Depends(get_user_context),
):
    try:
        dossier = build_case_dossier(db, case_id, user)
        content, media_type, filename = export_dossier(dossier, format)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/{case_id}/fiu-workflow")
def update_fiu_workflow_status(
    case_id: str,
    req: FiuWorkflowUpdate,
    db: Session = Depends(get_db),
    user: UserContext = Depends(require_write_access),
):
    """
    Module P: Update internal AML / FIU-related reporting preparation status.
    Workflow-support only — does NOT transmit data to FIU-IND.
    """
    new_status = req.status.strip().upper()
    if new_status not in FIU_WORKFLOW_STATES:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid workflow status '{new_status}'. Allowed: {', '.join(sorted(FIU_WORKFLOW_STATES))}.",
        )
    case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == case_id).first()
    if not case_obj:
        raise HTTPException(status_code=404, detail="Investigation case not found.")
    assert_case_access(user, case_id, case_obj.allowed_roles_json)

    prev = case_obj.fiu_workflow_status or "DRAFT"
    case_obj.fiu_workflow_status = new_status

    last = db.query(AuditLog).filter(AuditLog.case_id == case_id).order_by(AuditLog.id.desc()).first()
    prev_hash = last.verification_hash if last else GENESIS_HASH
    actor = f"ComplianceOfficer ({user.user_id})"
    action = "FIU_WORKFLOW_UPDATED"
    ts = datetime.datetime.utcnow()
    payload = {"previous_status": prev, "new_status": new_status, "notes": req.notes}
    db.add(AuditLog(
        case_id=case_id,
        alert_id=case_obj.alert_id,
        actor=actor,
        action_type=action,
        description=f"Internal AML/FIU review status changed from {prev} to {new_status}. {req.notes}".strip(),
        input_payload={"previous_status": prev},
        output_payload=payload,
        execution_time_ms=0.0,
        verification_hash=entry_hash(actor, action, ts, payload, prev_hash),
        prev_hash=prev_hash,
        timestamp=ts,
    ))
    db.commit()

    return {
        "case_id": case_id,
        "previous_status": prev,
        "fiu_workflow_status": new_status,
        "disclaimer": (
            "Internal compliance review status recorded. SentinelGraph AI does not directly submit STRs to FIU-IND."
        ),
    }
