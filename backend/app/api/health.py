import datetime
from fastapi import APIRouter
from app.config import settings
from app.services.seed import seed_state
from app.services.llm_client import llm_client

router = APIRouter(tags=["Health"])


@router.get("/health")
def get_health():
    return {
        "status": "healthy",
        "service": settings.PROJECT_NAME,
        "version": settings.VERSION,
        "environment": settings.ENVIRONMENT,
        "llm_mode": "fallback_offline" if not llm_client.enabled else f"live_{llm_client.provider}",
        "llm": llm_client.describe(),
        "data_ready": seed_state["ready"],
        "data_stage": seed_state["stage"],
        "timestamp": datetime.datetime.utcnow().isoformat()
    }
