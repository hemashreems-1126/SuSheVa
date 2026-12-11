"""Modules B–I Intelligence API Router (`/api/intelligence/*`)."""
import datetime
from typing import Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.db.models import InvestigationCase
from app.db.session import get_db
from app.security import UserContext, assert_case_access, get_user_context
from app.services.anomaly_engine import run_multi_model_anomaly_scan
from app.services.cross_case import analyze_cross_case_intelligence
from app.services.fund_flow import (
    build_investigation_timeline,
    query_interactive_graph,
    reconstruct_fund_flow,
)
from app.services.money import to_decimal
from app.services.network_discovery import detect_circular_flows, discover_hidden_networks
from app.services.risk_engine import score_account_risk, score_risk_leaderboard

router = APIRouter(prefix="/intelligence", tags=["Financial Intelligence"])


class FundFlowRequest(BaseModel):
    origin_txn_id: Optional[str] = None
    account_id: Optional[str] = None
    max_hops: int = Field(default=4, ge=1, le=6)
    time_window_hours: int = Field(default=72, ge=1, le=720)
    allocation_method: str = Field(default="PROPORTIONAL", description="PROPORTIONAL or FIFO")
    min_amount: float = Field(default=1.0, ge=0.01)


class AnomalyScanRequest(BaseModel):
    contamination: float = Field(default=0.04, ge=0.01, le=0.20)
    z_threshold: float = Field(default=2.8, ge=1.5, le=6.0)
    limit: int = Field(default=40, ge=1, le=100)


class RiskLeaderboardRequest(BaseModel):
    limit: int = Field(default=25, ge=1, le=100)
    weights: Optional[Dict[str, float]] = None


@router.post("/fund-flow")
def run_fund_flow_reconstruction(
    req: FundFlowRequest,
    db: Session = Depends(get_db),
    _user: UserContext = Depends(get_user_context),
):
    if not req.origin_txn_id and not req.account_id:
        raise HTTPException(status_code=400, detail="Provide either origin_txn_id or account_id.")
    try:
        return reconstruct_fund_flow(
            db,
            origin_txn_id=req.origin_txn_id,
            account_id=req.account_id,
            max_hops=req.max_hops,
            time_window_hours=req.time_window_hours,
            allocation_method=req.allocation_method,
            min_amount=to_decimal(req.min_amount),
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/graph")
def get_interactive_graph(
    account_id: Optional[str] = None,
    max_hops: int = Query(default=2, ge=1, le=4),
    min_amount: Optional[float] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    institution: Optional[str] = None,
    risk_tier: Optional[str] = None,
    max_nodes: int = Query(default=60, ge=10, le=120),
    db: Session = Depends(get_db),
    _user: UserContext = Depends(get_user_context),
):
    sd = datetime.datetime.fromisoformat(start_date) if start_date else None
    ed = datetime.datetime.fromisoformat(end_date) if end_date else None
    return query_interactive_graph(
        db,
        account_id=account_id,
        max_hops=max_hops,
        min_amount=to_decimal(min_amount) if min_amount is not None else None,
        start_date=sd,
        end_date=ed,
        institution=institution,
        risk_tier=risk_tier,
        max_nodes=max_nodes,
    )


@router.get("/cycles")
def get_circular_transactions(
    account_id: Optional[str] = None,
    max_hops: int = Query(default=4, ge=2, le=5),
    window_hours: int = Query(default=72, ge=1, le=720),
    limit: int = Query(default=25, ge=1, le=100),
    db: Session = Depends(get_db),
    _user: UserContext = Depends(get_user_context),
):
    return detect_circular_flows(db, account_id=account_id, max_hops=max_hops, window_hours=window_hours, limit=limit)


@router.get("/timeline")
def get_timeline(
    case_id: Optional[str] = None,
    account_id: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    event_type: Optional[str] = None,
    db: Session = Depends(get_db),
    user: UserContext = Depends(get_user_context),
):
    if case_id:
        case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == case_id).first()
        if not case_obj:
            raise HTTPException(status_code=404, detail="Investigation case not found.")
        assert_case_access(user, case_id, case_obj.allowed_roles_json)
    sd = datetime.datetime.fromisoformat(start_date) if start_date else None
    ed = datetime.datetime.fromisoformat(end_date) if end_date else None
    return build_investigation_timeline(
        db, case_id=case_id, account_id=account_id, start_date=sd, end_date=ed, event_type=event_type
    )


@router.get("/risk/{account_id}")
def get_account_risk(
    account_id: str,
    db: Session = Depends(get_db),
    _user: UserContext = Depends(get_user_context),
):
    try:
        return score_account_risk(db, account_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/risk-leaderboard")
def get_risk_leaderboard(
    limit: int = Query(default=25, ge=1, le=100),
    db: Session = Depends(get_db),
    _user: UserContext = Depends(get_user_context),
):
    return score_risk_leaderboard(db, limit=limit)


@router.post("/risk-leaderboard")
def compute_custom_risk_leaderboard(
    req: RiskLeaderboardRequest,
    db: Session = Depends(get_db),
    _user: UserContext = Depends(get_user_context),
):
    return score_risk_leaderboard(db, limit=req.limit, weights=req.weights)


@router.post("/anomalies/scan")
def scan_anomalies(
    req: AnomalyScanRequest,
    db: Session = Depends(get_db),
    _user: UserContext = Depends(get_user_context),
):
    return run_multi_model_anomaly_scan(
        db, contamination=req.contamination, z_threshold=req.z_threshold, limit=req.limit
    )


@router.get("/hidden-networks")
def get_hidden_networks(
    min_component_size: int = Query(default=3, ge=2, le=20),
    top_k: int = Query(default=12, ge=3, le=30),
    db: Session = Depends(get_db),
    _user: UserContext = Depends(get_user_context),
):
    return discover_hidden_networks(db, min_component_size=min_component_size, top_k=top_k)


@router.get("/cross-case")
def get_cross_case_intelligence(
    account_query: Optional[str] = None,
    min_shared_cases: int = Query(default=1, ge=1, le=10),
    db: Session = Depends(get_db),
    user: UserContext = Depends(get_user_context),
):
    return analyze_cross_case_intelligence(
        db, user=user, account_query=account_query, min_shared_cases=min_shared_cases
    )
