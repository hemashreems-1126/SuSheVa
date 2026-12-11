"""AI automation status: auto-investigation queue, LLM configuration and the AI-vs-human share."""
from typing import Optional

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.security import require_admin
from app.services.automation import ai_share, auto_investigator
from app.services.llm_client import llm_client

router = APIRouter(prefix="/automation", tags=["AI Automation"])


@router.get("/status")
def automation_status(db: Session = Depends(get_db)):
    return {"worker": auto_investigator.status(), "llm": llm_client.describe(), "ai_share": ai_share(db)}


@router.get("/ai-share")
def get_ai_share(case_id: Optional[str] = None, db: Session = Depends(get_db)):
    return ai_share(db, case_id)


@router.post("/run-now", dependencies=[Depends(require_admin)])
def run_now():
    """Wake the worker immediately instead of waiting for the next sweep."""
    auto_investigator.wake()
    return {"queued": True, "queue": auto_investigator.queue_size()}
