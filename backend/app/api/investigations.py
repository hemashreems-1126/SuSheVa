import datetime
import uuid
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import case, func
from sqlalchemy.orm import Session, selectinload
from app.db.session import get_db
from app.security import UserContext, get_user_context
from app.agents.auditing import GENESIS_HASH, entry_hash
from app.db.models import (
    InvestigationCase,
    AuditLog,
    InvestigatorFeedback
)
from app.schemas.case import (
    StartInvestigationRequest,
    InvestigationCaseSummaryResponse,
    InvestigationCaseDetailResponse,
    InvestigatorFeedbackCreate,
    InvestigatorFeedbackResponse
)
from app.agents.workflow import execute_investigation_case

router = APIRouter(prefix="/investigations", tags=["Investigations"])


@router.get("", response_model=List[InvestigationCaseSummaryResponse])
def list_investigations(
    status: Optional[str] = None,
    decision: Optional[str] = None,
    risk_band: Optional[str] = None,
    planner_mode: Optional[str] = None,
    review: Optional[str] = Query(default=None, pattern="^(pending|done)$"),
    filing: Optional[str] = Query(default=None, pattern="^(FILE_STR|NO_FILE)$"),
    order: str = Query(default="newest", pattern="^(newest|urgency)$"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db)
):
    query = db.query(InvestigationCase).options(selectinload(InvestigationCase.feedback))
    if review == "pending":
        query = query.filter(~InvestigationCase.feedback.any())
    elif review == "done":
        query = query.filter(InvestigationCase.feedback.any())
    if filing:
        query = query.filter(InvestigationCase.filing_decision_code == filing)
    if order == "urgency":
        # Tier 1 STRs first, then Tier 2, Tier 3, then "don't file"; oldest first within each (deadline order).
        urgency = case(
            (InvestigationCase.filing_tier_code == "TIER_1_URGENT", 0),
            (InvestigationCase.filing_tier_code == "TIER_2_PRIORITY", 1),
            (InvestigationCase.filing_decision_code == "FILE_STR", 2),
            else_=3,
        )
        query = query.order_by(urgency, InvestigationCase.completed_at.asc())
    if status:
        query = query.filter(InvestigationCase.status == status)
    if decision:
        query = query.filter(InvestigationCase.final_decision == decision)
    if risk_band:
        query = query.filter(InvestigationCase.final_risk_band == risk_band)
    if planner_mode:
        query = query.filter(InvestigationCase.planner_mode == planner_mode)

    if order == "newest":
        query = query.order_by(InvestigationCase.created_at.desc())
    return query.offset(offset).limit(limit).all()


@router.get("/counts/summary")
def investigation_counts(db: Session = Depends(get_db)):
    """Counts for the Cases inbox tabs and the Overview."""
    base = db.query(InvestigationCase)
    pending = base.filter(~InvestigationCase.feedback.any())
    by_rec = dict(db.query(InvestigationCase.filing_decision_code, func.count(InvestigationCase.id))
                  .group_by(InvestigationCase.filing_decision_code).all())
    by_tier = dict(db.query(InvestigationCase.filing_tier_code, func.count(InvestigationCase.id))
                   .filter(InvestigationCase.filing_decision_code == "FILE_STR")
                   .group_by(InvestigationCase.filing_tier_code).all())
    return {
        "total": base.count(),
        "pending_review": pending.count(),
        "pending_str": pending.filter(InvestigationCase.filing_decision_code == "FILE_STR").count(),
        "reviewed": base.filter(InvestigationCase.feedback.any()).count(),
        "by_recommendation": {k or "PENDING": v for k, v in by_rec.items()},
        "str_by_tier": {k or "UNTIERED": v for k, v in by_tier.items()},
    }


@router.get("/{case_id}", response_model=InvestigationCaseDetailResponse)
def get_investigation_detail(case_id: str, db: Session = Depends(get_db)):
    case_obj = db.query(InvestigationCase).options(
        selectinload(InvestigationCase.evidence_items),
        selectinload(InvestigationCase.hypotheses),
        selectinload(InvestigationCase.audit_logs),
        selectinload(InvestigationCase.feedback)
    ).filter(InvestigationCase.case_id == case_id).first()
    
    if not case_obj:
        raise HTTPException(status_code=404, detail="Investigation case not found")

    return case_obj


@router.post("/start", response_model=InvestigationCaseDetailResponse)
def start_investigation(
    req: StartInvestigationRequest,
    db: Session = Depends(get_db)
):
    """
    Executes full multi-agent LangGraph investigation pipeline:
    Supervisor -> Planner -> Hypotheses -> 6 Subagents -> Reasoning -> Risk Scoring -> Auditing -> SAR Drafter.
    """
    case_id = f"CASE_{uuid.uuid4().hex[:8].upper()}"

    try:
        execute_investigation_case(
            case_id=case_id,
            alert_id=req.alert_id,
            planner_mode=req.planner_mode
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Investigation workflow failed: {str(e)}")

    case_obj = db.query(InvestigationCase).options(
        selectinload(InvestigationCase.evidence_items),
        selectinload(InvestigationCase.hypotheses),
        selectinload(InvestigationCase.audit_logs),
        selectinload(InvestigationCase.feedback)
    ).filter(InvestigationCase.case_id == case_id).first()
    
    if not case_obj:
        raise HTTPException(status_code=500, detail="Failed to retrieve completed investigation case")
    return case_obj


@router.post("/{case_id}/feedback", response_model=InvestigatorFeedbackResponse)
def submit_investigator_feedback(
    case_id: str,
    feedback_in: InvestigatorFeedbackCreate,
    db: Session = Depends(get_db)
):
    """
    Step 11: Investigator Feedback Loop for Continuous Learning & Threshold Tuning.
    """
    case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == case_id).first()
    if not case_obj:
        raise HTTPException(status_code=404, detail="Investigation case not found")

    # Approval gate: an analyst cannot sign off ("AGREE") on a report that still contains
    # claims the Fact Checker could not verify against the ledger. Disagreeing/overriding is allowed.
    verification = (case_obj.sar_narrative_json or {}).get("verification") or {}
    if feedback_in.feedback_type == "AGREE" and verification.get("approval_status") == "BLOCKED_UNVERIFIED_CLAIMS":
        raise HTTPException(
            status_code=409,
            detail=(
                f"Approval blocked: {verification.get('unverified_claims', 0)} claim(s) in the report are not "
                f"supported by the ledger. Correct or remove them, or record a DISAGREE/OVERRIDE instead."
            ),
        )

    feedback_obj = InvestigatorFeedback(
        case_id=case_id,
        investigator_id=feedback_in.investigator_id,
        feedback_type=feedback_in.feedback_type,
        notes=feedback_in.notes,
        adjusted_decision=feedback_in.adjusted_decision
    )
    db.add(feedback_obj)

    # Every analyst action is appended to the case's hash chain — sign-off is the most
    # important event in the audit trail, whether or not it changes the decision.
    original_decision = case_obj.final_decision
    overridden = bool(feedback_in.adjusted_decision and feedback_in.adjusted_decision != original_decision)
    if overridden:
        case_obj.final_decision = feedback_in.adjusted_decision
        case_obj.decision_rationale = (
            f"[HUMAN OVERRIDE by {feedback_in.investigator_id}]: {feedback_in.notes} "
            f"(Original system decision: {original_decision})"
        )
    last = db.query(AuditLog).filter(AuditLog.case_id == case_id).order_by(AuditLog.id.desc()).first()
    prev_hash = last.verification_hash if last else GENESIS_HASH
    actor = f"ComplianceOfficer ({feedback_in.investigator_id})"
    action = "DECISION_OVERRIDDEN" if overridden else f"ANALYST_{feedback_in.feedback_type}"
    payload = {
        "feedback_type": feedback_in.feedback_type,
        "notes": feedback_in.notes,
        "original_decision": original_decision,
        "new_decision": case_obj.final_decision,
    }
    ts = datetime.datetime.utcnow()
    db.add(AuditLog(
        case_id=case_id,
        alert_id=case_obj.alert_id,
        actor=actor,
        action_type=action,
        description=(f"Analyst changed decision from {original_decision} to {case_obj.final_decision}. Reason: {feedback_in.notes}"
                     if overridden else f"Analyst recorded {feedback_in.feedback_type}. Notes: {feedback_in.notes}"),
        input_payload={"original_decision": original_decision},
        output_payload=payload,
        execution_time_ms=0.0,
        verification_hash=entry_hash(actor, action, ts, payload, prev_hash),
        prev_hash=prev_hash,
        timestamp=ts,
    ))

    db.commit()
    db.refresh(feedback_obj)
    return feedback_obj


# ---------------------------------------------------------------- AI-first review helpers
@router.get("/{case_id}/briefing")
def get_case_briefing(case_id: str, refresh: bool = False, db: Session = Depends(get_db)):
    """Plain-English AI briefing built only from fact-checked claims (generated once, then cached)."""
    from app.services.case_ai import build_briefing
    case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == case_id).first()
    if not case_obj:
        raise HTTPException(status_code=404, detail="Investigation case not found")
    return build_briefing(db, case_obj, force=refresh)


@router.get("/{case_id}/disagree-suggestions")
def get_disagree_suggestions(case_id: str, db: Session = Depends(get_db)):
    """Likely reasons to disagree, so the analyst can pick one instead of typing from scratch."""
    from app.services.case_ai import disagree_suggestions
    case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == case_id).first()
    if not case_obj:
        raise HTTPException(status_code=404, detail="Investigation case not found")
    return disagree_suggestions(case_obj)


@router.get("/{case_id}/linked")
def get_linked_cases(case_id: str, db: Session = Depends(get_db), user: UserContext = Depends(get_user_context)):
    """Other investigations that share accounts with this one (respects case-level access)."""
    from app.services.cross_case import linked_cases_for
    try:
        return linked_cases_for(db, user, case_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
