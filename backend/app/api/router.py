from fastapi import APIRouter
from app.api.health import router as health_router
from app.api.alerts import router as alerts_router
from app.api.investigations import router as investigations_router
from app.api.audit import router as audit_router
from app.api.evaluation import router as evaluation_router
from app.api.entities import router as entities_router
from app.api.transactions import router as transactions_router
from app.api.intelligence import router as intelligence_router
from app.api.assistant import router as assistant_router
from app.api.reports import router as reports_router
from app.api.evidence import router as evidence_router
from app.api.workspace import router as workspace_router
from app.api.recovery import router as recovery_router
from app.api.automation import router as automation_router

api_router = APIRouter()

api_router.include_router(health_router)
api_router.include_router(alerts_router)
api_router.include_router(investigations_router)
api_router.include_router(audit_router)
api_router.include_router(evaluation_router)
api_router.include_router(entities_router)
api_router.include_router(transactions_router)
api_router.include_router(intelligence_router)
api_router.include_router(assistant_router)
api_router.include_router(reports_router)
api_router.include_router(evidence_router)
api_router.include_router(workspace_router)
api_router.include_router(recovery_router)
api_router.include_router(automation_router)
