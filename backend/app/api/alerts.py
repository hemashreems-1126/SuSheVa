from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlalchemy.orm import Session
from app.db.session import get_db
from app.security import require_admin
from app.db.models import Alert, Transaction, Customer, InvestigationCase
from app.schemas.alert import AlertResponse, AlertGenerateRequest, AlertPrioritizeRequest
from app.services.data_generator import SyntheticAMLDataGenerator
from app.services.monitor import transaction_monitor
from app.services.triage import alert_triage_service

router = APIRouter(prefix="/alerts", tags=["Alerts"])


@router.get("", response_model=List[AlertResponse])
def list_alerts(
    status: Optional[str] = None,
    severity: Optional[str] = None,
    alert_type: Optional[str] = None,
    split_type: Optional[str] = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db)
):
    query = db.query(Alert)
    if status:
        query = query.filter(Alert.status == status)
    if severity:
        query = query.filter(Alert.severity == severity)
    if alert_type:
        query = query.filter(Alert.alert_type == alert_type)
    if split_type:
        query = query.filter(Alert.split_type == split_type)

    return query.order_by(Alert.priority_rank.asc(), Alert.created_at.desc()).offset(offset).limit(limit).all()


@router.get("/stats/summary")
def get_alert_stats(db: Session = Depends(get_db)):
    status_rows = db.query(Alert.status, func.count(Alert.id)).group_by(Alert.status).all()
    status_counts = {status: count for status, count in status_rows}
    total_alerts = sum(status_counts.values())

    type_rows = db.query(Alert.alert_type, func.count(Alert.id)).group_by(Alert.alert_type).all()
    type_counts = {alert_type: count for alert_type, count in type_rows}

    severity_rows = db.query(Alert.severity, func.count(Alert.id)).group_by(Alert.severity).all()
    severity_map = {sev: count for sev, count in severity_rows}
    severity_counts = {
        "CRITICAL": severity_map.get("CRITICAL", 0),
        "HIGH": severity_map.get("HIGH", 0),
        "MEDIUM": severity_map.get("MEDIUM", 0),
        "LOW": severity_map.get("LOW", 0),
    }

    total_customers = db.query(func.count(Customer.id)).scalar() or 0
    total_transactions = db.query(func.count(Transaction.id)).scalar() or 0
    fraud_txns = (
        db.query(func.count(Transaction.id))
        .filter(Transaction.is_fraud_injected == True)
        .scalar()
        or 0
    )
    total_cases = db.query(func.count(InvestigationCase.id)).scalar() or 0

    return {
        "total_alerts": total_alerts,
        "pending_alerts": status_counts.get("PENDING", 0),
        "triaged_alerts": status_counts.get("TRIAGED", 0),
        "investigating_alerts": status_counts.get("INVESTIGATING", 0),
        "closed_alerts": status_counts.get("CLOSED", 0),
        "escalated_alerts": status_counts.get("ESCALATED", 0),
        "total_customers": total_customers,
        "total_transactions": total_transactions,
        "fraud_transactions": fraud_txns,
        "total_cases_investigated": total_cases,
        "alert_type_breakdown": type_counts,
        "severity_breakdown": severity_counts,
    }


@router.get("/{alert_id}", response_model=AlertResponse)
def get_alert(alert_id: str, db: Session = Depends(get_db)):
    alt = db.query(Alert).filter(Alert.alert_id == alert_id).first()
    if not alt:
        raise HTTPException(status_code=404, detail="Alert not found")
    return alt


@router.post("/generate", dependencies=[Depends(require_admin)])
def generate_synthetic_alerts(
    req: AlertGenerateRequest,
    db: Session = Depends(get_db)
):
    """
    Generates a NEW synthetic ledger (replacing the current one, including all investigations and
    audit logs) and runs transaction monitoring on it. Requires `confirm_reset: true`.
    """
    if not req.confirm_reset:
        raise HTTPException(
            status_code=400,
            detail="This replaces the whole dataset, including investigations and audit logs. "
                   "Send confirm_reset=true to proceed.",
        )
    generator = SyntheticAMLDataGenerator(seed=req.seed)
    gen_stats = generator.generate_and_seed_database(
        db,
        num_customers=req.num_customers,
        num_transactions=req.num_transactions
    )
    alerts = transaction_monitor.scan_and_generate_alerts(db)

    return {
        "message": f"Successfully generated synthetic dataset and detected {len(alerts)} alerts.",
        "generation_stats": gen_stats,
        "alerts_generated_count": len(alerts)
    }


@router.post("/prioritize", response_model=List[AlertResponse])
def prioritize_alerts(
    req: AlertPrioritizeRequest,
    db: Session = Depends(get_db)
):
    """
    Phase 1, Step 2: Normalizes, deduplicates, and ranks alerts by priority.
    """
    triaged = alert_triage_service.prioritize_alerts(db, limit=req.batch_size or 100)
    return triaged
