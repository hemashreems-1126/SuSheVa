"""
AI automation: the investigator only reviews.

* ``AutoInvestigator``: a background worker that triages new alerts and runs the full 15-agent
  investigation on every triaged alert that has no case yet, highest priority first. With an LLM
  configured it uses the adaptive (LLM) planner; otherwise the static compliance checklist.
* ``ai_share``: how much of the recorded work was done by AI vs a person, computed from the
  SHA-256 audit chain (human entries are the ones written by a compliance officer).
* ``file_by_date``: STR due date: 7 working days (Mon–Fri) after the AI concluded the case.
  Public holidays are not modelled.
"""
from __future__ import annotations

import datetime
import logging
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Dict, List, Optional

from sqlalchemy import func

from app.config import settings
from app.db.models import Alert, AuditLog, InvestigationCase
from app.db.session import SessionLocal
from app.services.llm_client import background_priority, llm_client

logger = logging.getLogger(__name__)

HUMAN_PREFIXES = ("ComplianceOfficer", "PrincipalOfficer", "Analyst (", "Investigator (")


def is_human_actor(actor: Optional[str]) -> bool:
    return bool(actor) and actor.startswith(HUMAN_PREFIXES)


def file_by_date(concluded_at: Optional[datetime.datetime], working_days: Optional[int] = None) -> Optional[datetime.date]:
    if not concluded_at:
        return None
    days = settings.STR_DUE_WORKING_DAYS if working_days is None else working_days
    d = concluded_at.date()
    added = 0
    while added < days:
        d += datetime.timedelta(days=1)
        if d.weekday() < 5:
            added += 1
    return d


def ai_share(db, case_id: Optional[str] = None) -> Dict[str, Any]:
    q = db.query(AuditLog.actor, AuditLog.action_type, func.count(AuditLog.id)).group_by(AuditLog.actor, AuditLog.action_type)
    if case_id:
        q = q.filter(AuditLog.case_id == case_id)
    ai = human = llm_ok = llm_fallback = 0
    human_actions: Dict[str, int] = {}
    for actor, action, n in q.all():
        if is_human_actor(actor):
            human += n
            human_actions[action] = human_actions.get(action, 0) + n
        else:
            ai += n
            if action == "LLM_CALL":
                llm_ok += n
            elif action == "LLM_FALLBACK":
                llm_fallback += n
    total = ai + human
    return {
        "scope": case_id or "all_cases",
        "ai_steps": ai,
        "human_steps": human,
        "ai_pct": round(100.0 * ai / total, 1) if total else None,
        "human_pct": round(100.0 * human / total, 1) if total else None,
        "human_actions": human_actions,
        "llm_calls": llm_ok,
        "llm_fallbacks": llm_fallback,
        "measured_from": "SHA-256 audit chain: every agent step, LLM call and human action is one entry",
    }


class AutoInvestigator:
    def __init__(self):
        self._thread: Optional[threading.Thread] = None
        self._stop = threading.Event()
        self._wake = threading.Event()
        self._lock = threading.Lock()
        self.state: Dict[str, Any] = {
            "enabled": settings.AUTO_INVESTIGATE, "running": False, "current": [],
            "investigated": 0, "errors": 0, "last_sweep_at": None, "last_error": None,
        }

    # ---- lifecycle
    def start(self) -> None:
        if not settings.AUTO_INVESTIGATE or (self._thread and self._thread.is_alive()):
            return
        self._stop.clear()
        self._thread = threading.Thread(target=self._loop, name="auto-investigator", daemon=True)
        self._thread.start()
        logger.info("Auto-investigation worker started.")

    def stop(self) -> None:
        self._stop.set()
        self._wake.set()

    def wake(self) -> None:
        self._wake.set()

    # ---- work
    def _loop(self) -> None:
        from app.services.seed import seed_state
        while not self._stop.is_set():
            if seed_state.get("ready") and seed_state.get("stage") == "ready":
                try:
                    self.sweep()
                except Exception as exc:  # never kill the worker
                    logger.exception("Auto-investigation sweep failed")
                    self.state.update(last_error=str(exc)[:300])
            self._wake.wait(settings.AUTO_INVESTIGATE_INTERVAL_S)
            self._wake.clear()

    def pending_alert_ids(self, limit: int) -> List[str]:
        db = SessionLocal()
        try:
            if db.query(Alert).filter(Alert.status == "PENDING").first():
                from app.services.triage import alert_triage_service
                alert_triage_service.prioritize_alerts(db, limit=1000)
            rows = (db.query(Alert.alert_id)
                    .outerjoin(InvestigationCase, InvestigationCase.alert_id == Alert.alert_id)
                    .filter(InvestigationCase.id.is_(None), Alert.status == "TRIAGED")
                    .order_by(Alert.priority_rank.is_(None), Alert.priority_rank.asc(), Alert.raw_score.desc())
                    .limit(limit).all())
            return [r[0] for r in rows]
        finally:
            db.close()

    def queue_size(self) -> int:
        db = SessionLocal()
        try:
            return (db.query(func.count(Alert.id))
                    .outerjoin(InvestigationCase, InvestigationCase.alert_id == Alert.alert_id)
                    .filter(InvestigationCase.id.is_(None), Alert.status.in_(("TRIAGED", "PENDING"))).scalar() or 0)
        finally:
            db.close()

    def sweep(self) -> int:
        with self._lock:
            ids = self.pending_alert_ids(settings.AUTO_INVESTIGATE_BATCH)
            self.state.update(running=bool(ids), last_sweep_at=datetime.datetime.utcnow().isoformat())
            if not ids:
                return 0
            workers = 1 if settings.DATABASE_URL.startswith("sqlite") else max(1, settings.AUTO_INVESTIGATE_CONCURRENCY)
            done = 0
            with ThreadPoolExecutor(max_workers=workers, thread_name_prefix="investigate") as pool:
                for ok in pool.map(self.investigate_one, ids):
                    done += int(ok)
                    if self._stop.is_set():
                        break
            self.state["running"] = False
            return done

    def investigate_one(self, alert_id: str) -> bool:
        from app.agents.workflow import execute_investigation_case
        planner = "adaptive" if llm_client.enabled else "static"
        self.state["current"].append(alert_id)
        t0 = time.time()
        try:
            case_id = f"CASE_{uuid.uuid4().hex[:8].upper()}"
            with background_priority():  # leaves part of the daily quota for the investigator
                execute_investigation_case(case_id, alert_id, planner)
                self._brief(case_id)
            self.state["investigated"] += 1
            logger.info("AI investigated %s in %.1fs (%s planner)", alert_id, time.time() - t0, planner)
            return True
        except Exception as exc:
            self.state["errors"] += 1
            self.state["last_error"] = f"{alert_id}: {str(exc)[:200]}"
            logger.warning("Auto-investigation of %s failed: %s", alert_id, exc)
            return False
        finally:
            if alert_id in self.state["current"]:
                self.state["current"].remove(alert_id)

    @staticmethod
    def _brief(case_id: str) -> None:
        """Write the analyst briefing straight away, so the case is ready to review when opened."""
        from app.services.case_ai import build_briefing
        db = SessionLocal()
        try:
            case = db.query(InvestigationCase).filter(InvestigationCase.case_id == case_id).first()
            if case:
                build_briefing(db, case)
        except Exception as exc:
            logger.warning("Briefing for %s failed: %s", case_id, exc)
        finally:
            db.close()

    def status(self) -> Dict[str, Any]:
        return {**self.state, "current": list(self.state["current"]), "queue": self.queue_size(),
                "batch_size": settings.AUTO_INVESTIGATE_BATCH, "interval_s": settings.AUTO_INVESTIGATE_INTERVAL_S,
                "planner": "adaptive (LLM)" if llm_client.enabled else "static checklist"}


auto_investigator = AutoInvestigator()
