"""AI automation: auto-investigation worker, AI-vs-human share, STR due dates."""
import datetime

from fastapi.testclient import TestClient

from app.db.models import Alert, AuditLog, InvestigationCase
from app.db.session import SessionLocal
from app.main import app
from app.services.automation import ai_share, auto_investigator, file_by_date, is_human_actor


def test_file_by_date_skips_weekends():
    friday = datetime.datetime(2026, 12, 11, 10, 0)          # a Friday
    assert file_by_date(friday) == datetime.date(2026, 12, 22)  # 7 working days later (Tuesday)
    assert file_by_date(None) is None


def test_human_actor_detection():
    assert is_human_actor("ComplianceOfficer (SB-AML-2189)")
    assert not is_human_actor("FactCheckerAgent (Deterministic Python)")
    assert not is_human_actor("LLM (groq:llama-3.3-70b-versatile)")


def test_worker_investigates_a_triaged_alert_and_share_is_measured():
    with TestClient(app):  # runs startup (DB + seed)
        db = SessionLocal()
        try:
            alert = (db.query(Alert).outerjoin(InvestigationCase, InvestigationCase.alert_id == Alert.alert_id)
                     .filter(InvestigationCase.id.is_(None)).first())
            assert alert is not None
            alert.status = "TRIAGED"
            alert.priority_rank = 0  # make it first in the queue
            db.commit()
            alert_id = alert.alert_id
        finally:
            db.close()

        assert alert_id in auto_investigator.pending_alert_ids(5)
        assert auto_investigator.investigate_one(alert_id)

        db = SessionLocal()
        try:
            case = db.query(InvestigationCase).filter(InvestigationCase.alert_id == alert_id).first()
            assert case is not None and case.status == "COMPLETED"
            assert alert_id not in auto_investigator.pending_alert_ids(1000)
            share = ai_share(db, case.case_id)
            assert share["ai_steps"] > 0 and share["human_steps"] == 0 and share["ai_pct"] == 100.0
        finally:
            db.close()


def test_automation_status_endpoint():
    with TestClient(app) as client:
        r = client.get("/api/automation/status")
        assert r.status_code == 200
        body = r.json()
        assert {"worker", "llm", "ai_share"} <= set(body)
        assert body["llm"]["provider"] == "mock"
