"""Module J API: Grounded Natural Language Investigation Assistant (`/api/assistant/*`)."""
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.db.models import AssistantMessage, InvestigationCase
from app.db.session import get_db
from app.security import UserContext, assert_case_access, get_user_context
from app.services.assistant import answer_investigation_question

router = APIRouter(prefix="/assistant", tags=["AI Investigation Assistant"])


class AssistantQueryRequest(BaseModel):
    question: str = Field(..., min_length=2, max_length=1000)
    case_id: Optional[str] = None
    session_id: str = Field(default="default", max_length=64)


@router.post("/query")
def query_assistant(
    req: AssistantQueryRequest,
    db: Session = Depends(get_db),
    user: UserContext = Depends(get_user_context),
):
    try:
        return answer_investigation_question(
            db,
            question=req.question,
            user=user,
            case_id=req.case_id,
            session_id=req.session_id,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/history")
def get_assistant_history(
    case_id: Optional[str] = None,
    session_id: str = Query(default="default"),
    limit: int = Query(default=40, ge=1, le=200),
    db: Session = Depends(get_db),
    user: UserContext = Depends(get_user_context),
):
    if case_id:
        case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == case_id).first()
        if case_obj:
            assert_case_access(user, case_id, case_obj.allowed_roles_json)
    q = db.query(AssistantMessage).filter(AssistantMessage.session_id == session_id)
    if case_id:
        q = q.filter(AssistantMessage.case_id == case_id)
    rows = q.order_by(AssistantMessage.created_at.asc()).limit(limit).all()
    return [
        {
            "id": m.id,
            "case_id": m.case_id,
            "session_id": m.session_id,
            "actor": m.actor,
            "role": m.role,
            "content": m.content,
            "tools_used": m.tools_used_json or [],
            "citations": m.citations_json or {},
            "created_at": m.created_at.isoformat() if m.created_at else None,
        }
        for m in rows
    ]
