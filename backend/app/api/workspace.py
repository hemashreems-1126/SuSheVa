"""Modules M & O API: Case Management, Assignments, Follow-Up Tasks & Collaborative Workspace (`/api/workspace/*`)."""
import datetime
import uuid
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.agents.auditing import GENESIS_HASH, entry_hash
from app.db.models import AuditLog, CaseComment, CaseTask, InvestigationCase
from app.db.session import get_db
from app.security import UserContext, assert_case_access, get_user_context, require_write_access
from app.services.money import fmt_money, to_decimal

router = APIRouter(prefix="/workspace", tags=["Case Workspace & Collaboration"])


class CreateCaseRequest(BaseModel):
    title: str = Field(..., min_length=3, max_length=255)
    priority: str = Field(default="HIGH")
    assigned_to: Optional[str] = None
    complaint_ref: Optional[str] = None
    reported_loss_amount: Optional[str] = None
    origin_txn_id: Optional[str] = None
    subject_account_id: Optional[str] = None
    subject_name: Optional[str] = None
    notes: Optional[str] = None
    allowed_roles: Optional[List[str]] = None


class UpdateCaseRequest(BaseModel):
    title: Optional[str] = None
    priority: Optional[str] = None
    status: Optional[str] = None
    assigned_to: Optional[str] = None
    complaint_ref: Optional[str] = None
    reported_loss_amount: Optional[str] = None
    origin_txn_id: Optional[str] = None
    allowed_roles: Optional[List[str]] = None


class CreateTaskRequest(BaseModel):
    title: str = Field(..., min_length=2, max_length=255)
    description: Optional[str] = None
    assigned_to: Optional[str] = None
    priority: str = Field(default="MEDIUM")
    due_date: Optional[str] = None


class UpdateTaskRequest(BaseModel):
    status: Optional[str] = None
    assigned_to: Optional[str] = None
    priority: Optional[str] = None
    due_date: Optional[str] = None


class CreateCommentRequest(BaseModel):
    body: str = Field(..., min_length=1, max_length=4000)
    comment_type: str = Field(default="NOTE")  # NOTE, OBSERVATION, REVIEW, NOTIFICATION
    linked_txn_id: Optional[str] = None
    linked_account_id: Optional[str] = None


def _append_case_audit(db: Session, case_obj: InvestigationCase, user: UserContext, action: str, description: str, payload: dict):
    last = db.query(AuditLog).filter(AuditLog.case_id == case_obj.case_id).order_by(AuditLog.id.desc()).first()
    prev_hash = last.verification_hash if last else GENESIS_HASH
    actor = f"ComplianceOfficer ({user.user_id})"
    ts = datetime.datetime.utcnow()
    db.add(AuditLog(
        case_id=case_obj.case_id,
        alert_id=case_obj.alert_id,
        actor=actor,
        action_type=action,
        description=description,
        input_payload={"user_role": user.role},
        output_payload=payload,
        execution_time_ms=0.0,
        verification_hash=entry_hash(actor, action, ts, payload, prev_hash),
        prev_hash=prev_hash,
        timestamp=ts,
    ))


@router.post("/cases")
def create_manual_case(
    req: CreateCaseRequest,
    db: Session = Depends(get_db),
    user: UserContext = Depends(require_write_access),
):
    """Module M: Open a manual or cybercrime-complaint investigation case."""
    case_id = f"CASE_MAN_{uuid.uuid4().hex[:8].upper()}"
    loss_str = fmt_money(to_decimal(req.reported_loss_amount)) if req.reported_loss_amount else None
    nar_seed = {}
    if req.subject_name or req.subject_account_id:
        nar_seed = {
            "subject_name": req.subject_name or req.title,
            "subject_accounts": [req.subject_account_id] if req.subject_account_id else [],
            "filing_decision": {"decision": "PENDING", "reasons": [req.notes] if req.notes else []},
        }

    case_obj = InvestigationCase(
        case_id=case_id,
        alert_id=None,
        title=req.title.strip(),
        priority=req.priority.upper(),
        assigned_to=(req.assigned_to or user.user_id).strip(),
        complaint_ref=(req.complaint_ref or "").strip() or None,
        reported_loss_amount=loss_str,
        origin_txn_id=(req.origin_txn_id or "").strip() or None,
        fiu_workflow_status="DRAFT",
        allowed_roles_json=req.allowed_roles,
        planner_mode="manual",
        status="OPEN",
        final_risk_score=0.0,
        final_risk_band=req.priority.upper() if req.priority.upper() in {"LOW", "MEDIUM", "HIGH", "CRITICAL"} else "MEDIUM",
        final_decision="REVIEW",
        sar_narrative_json=nar_seed or None,
    )
    db.add(case_obj)
    db.flush()

    if req.notes and req.notes.strip():
        db.add(CaseComment(
            case_id=case_id,
            author=user.user_id,
            author_role=user.role,
            comment_type="OBSERVATION",
            body=req.notes.strip(),
            linked_txn_id=req.origin_txn_id,
            linked_account_id=req.subject_account_id,
        ))

    _append_case_audit(
        db, case_obj, user, "CASE_CREATED",
        f"Opened manual investigation case '{case_obj.title}' (priority {case_obj.priority}, assigned to {case_obj.assigned_to}).",
        {"title": case_obj.title, "priority": case_obj.priority, "complaint_ref": case_obj.complaint_ref},
    )
    db.commit()
    return {
        "case_id": case_obj.case_id,
        "title": case_obj.title,
        "priority": case_obj.priority,
        "status": case_obj.status,
        "assigned_to": case_obj.assigned_to,
        "complaint_ref": case_obj.complaint_ref,
        "reported_loss_amount": case_obj.reported_loss_amount,
        "origin_txn_id": case_obj.origin_txn_id,
        "fiu_workflow_status": case_obj.fiu_workflow_status,
    }


@router.patch("/cases/{case_id}")
def update_case_metadata(
    case_id: str,
    req: UpdateCaseRequest,
    db: Session = Depends(get_db),
    user: UserContext = Depends(require_write_access),
):
    case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == case_id).first()
    if not case_obj:
        raise HTTPException(status_code=404, detail="Investigation case not found.")
    assert_case_access(user, case_id, case_obj.allowed_roles_json)

    changes = {}
    if req.title is not None:
        case_obj.title = req.title.strip()
        changes["title"] = case_obj.title
    if req.priority is not None:
        case_obj.priority = req.priority.upper()
        changes["priority"] = case_obj.priority
    if req.status is not None:
        case_obj.status = req.status.upper()
        changes["status"] = case_obj.status
    if req.assigned_to is not None:
        case_obj.assigned_to = req.assigned_to.strip()
        changes["assigned_to"] = case_obj.assigned_to
    if req.complaint_ref is not None:
        case_obj.complaint_ref = req.complaint_ref.strip() or None
        changes["complaint_ref"] = case_obj.complaint_ref
    if req.reported_loss_amount is not None:
        case_obj.reported_loss_amount = fmt_money(to_decimal(req.reported_loss_amount))
        changes["reported_loss_amount"] = case_obj.reported_loss_amount
    if req.origin_txn_id is not None:
        case_obj.origin_txn_id = req.origin_txn_id.strip() or None
        changes["origin_txn_id"] = case_obj.origin_txn_id
    if req.allowed_roles is not None:
        case_obj.allowed_roles_json = req.allowed_roles
        changes["allowed_roles"] = req.allowed_roles

    _append_case_audit(db, case_obj, user, "CASE_UPDATED", f"Updated case fields: {', '.join(changes.keys())}.", changes)
    db.commit()
    return {"case_id": case_id, "updated": changes}


@router.get("/cases/{case_id}/tasks")
def list_case_tasks(
    case_id: str,
    db: Session = Depends(get_db),
    user: UserContext = Depends(get_user_context),
):
    case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == case_id).first()
    if not case_obj:
        raise HTTPException(status_code=404, detail="Case not found.")
    assert_case_access(user, case_id, case_obj.allowed_roles_json)
    rows = db.query(CaseTask).filter(CaseTask.case_id == case_id).order_by(CaseTask.created_at.desc()).all()
    return [
        {
            "id": t.id, "case_id": t.case_id, "title": t.title, "description": t.description,
            "assigned_to": t.assigned_to, "priority": t.priority, "status": t.status,
            "due_date": t.due_date, "created_by": t.created_by,
            "created_at": t.created_at.isoformat() if t.created_at else None,
        }
        for t in rows
    ]


@router.post("/cases/{case_id}/tasks")
def create_case_task(
    case_id: str,
    req: CreateTaskRequest,
    db: Session = Depends(get_db),
    user: UserContext = Depends(require_write_access),
):
    case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == case_id).first()
    if not case_obj:
        raise HTTPException(status_code=404, detail="Case not found.")
    assert_case_access(user, case_id, case_obj.allowed_roles_json)
    task = CaseTask(
        case_id=case_id,
        title=req.title.strip(),
        description=(req.description or "").strip() or None,
        assigned_to=(req.assigned_to or user.user_id).strip(),
        priority=req.priority.upper(),
        status="OPEN",
        due_date=req.due_date,
        created_by=user.user_id,
    )
    db.add(task)
    db.flush()
    _append_case_audit(db, case_obj, user, "TASK_CREATED", f"Created follow-up task: {task.title}", {"task_id": task.id, "title": task.title})
    db.commit()
    return {
        "id": task.id, "case_id": task.case_id, "title": task.title, "description": task.description,
        "assigned_to": task.assigned_to, "priority": task.priority, "status": task.status,
        "due_date": task.due_date, "created_by": task.created_by,
        "created_at": task.created_at.isoformat() if task.created_at else None,
    }


@router.patch("/tasks/{task_id}")
def update_case_task(
    task_id: int,
    req: UpdateTaskRequest,
    db: Session = Depends(get_db),
    user: UserContext = Depends(require_write_access),
):
    task = db.query(CaseTask).filter(CaseTask.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found.")
    case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == task.case_id).first()
    if case_obj:
        assert_case_access(user, task.case_id, case_obj.allowed_roles_json)
    if req.status:
        task.status = req.status.upper()
    if req.assigned_to is not None:
        task.assigned_to = req.assigned_to.strip()
    if req.priority:
        task.priority = req.priority.upper()
    if req.due_date is not None:
        task.due_date = req.due_date
    task.updated_at = datetime.datetime.utcnow()
    if case_obj:
        _append_case_audit(db, case_obj, user, "TASK_UPDATED", f"Task #{task.id} ({task.title}) -> {task.status}", {"task_id": task.id, "status": task.status})
    db.commit()
    return {"id": task.id, "status": task.status, "assigned_to": task.assigned_to, "priority": task.priority}


@router.get("/cases/{case_id}/comments")
def list_case_comments(
    case_id: str,
    db: Session = Depends(get_db),
    user: UserContext = Depends(get_user_context),
):
    case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == case_id).first()
    if not case_obj:
        raise HTTPException(status_code=404, detail="Case not found.")
    assert_case_access(user, case_id, case_obj.allowed_roles_json)
    rows = db.query(CaseComment).filter(CaseComment.case_id == case_id).order_by(CaseComment.created_at.desc()).all()
    return [
        {
            "id": c.id, "case_id": c.case_id, "author": c.author, "author_role": c.author_role,
            "comment_type": c.comment_type, "body": c.body, "linked_txn_id": c.linked_txn_id,
            "linked_account_id": c.linked_account_id,
            "created_at": c.created_at.isoformat() if c.created_at else None,
        }
        for c in rows
    ]


@router.post("/cases/{case_id}/comments")
def create_case_comment(
    case_id: str,
    req: CreateCommentRequest,
    db: Session = Depends(get_db),
    user: UserContext = Depends(require_write_access),
):
    case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == case_id).first()
    if not case_obj:
        raise HTTPException(status_code=404, detail="Case not found.")
    assert_case_access(user, case_id, case_obj.allowed_roles_json)
    cmt = CaseComment(
        case_id=case_id,
        author=user.user_id,
        author_role=user.role,
        comment_type=req.comment_type.upper(),
        body=req.body.strip(),
        linked_txn_id=(req.linked_txn_id or "").strip() or None,
        linked_account_id=(req.linked_account_id or "").strip() or None,
    )
    db.add(cmt)
    db.flush()
    _append_case_audit(db, case_obj, user, "COMMENT_ADDED", f"Added {cmt.comment_type} note to case.", {"comment_id": cmt.id, "type": cmt.comment_type})
    db.commit()
    return {
        "id": cmt.id, "case_id": cmt.case_id, "author": cmt.author, "author_role": cmt.author_role,
        "comment_type": cmt.comment_type, "body": cmt.body, "linked_txn_id": cmt.linked_txn_id,
        "linked_account_id": cmt.linked_account_id,
        "created_at": cmt.created_at.isoformat() if cmt.created_at else None,
    }


@router.get("/cases/{case_id}/activity")
def get_case_activity_feed(
    case_id: str,
    db: Session = Depends(get_db),
    user: UserContext = Depends(get_user_context),
):
    case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == case_id).first()
    if not case_obj:
        raise HTTPException(status_code=404, detail="Case not found.")
    assert_case_access(user, case_id, case_obj.allowed_roles_json)

    logs = db.query(AuditLog).filter(AuditLog.case_id == case_id).order_by(AuditLog.timestamp.desc()).limit(60).all()
    return {
        "case_id": case_id,
        "metadata": {
            "title": case_obj.title or case_obj.subject_name or case_id,
            "priority": case_obj.priority or case_obj.final_risk_band,
            "status": case_obj.status,
            "assigned_to": case_obj.assigned_to or "Unassigned",
            "complaint_ref": case_obj.complaint_ref,
            "reported_loss_amount": case_obj.reported_loss_amount,
            "origin_txn_id": case_obj.origin_txn_id,
            "fiu_workflow_status": case_obj.fiu_workflow_status or "DRAFT",
        },
        "feed": [
            {
                "id": l.id,
                "actor": l.actor,
                "action_type": l.action_type,
                "description": l.description,
                "timestamp": l.timestamp.isoformat() if l.timestamp else None,
            }
            for l in logs
        ],
    }
