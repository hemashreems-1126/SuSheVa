"""Module L API: Digital Evidence Management Vault (`/api/evidence/*`)."""
import datetime
import hashlib
import os
import re
import uuid
from typing import List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.agents.auditing import GENESIS_HASH, entry_hash
from app.config import settings
from app.services.case_ai import extract_document
from app.db.models import AuditLog, DigitalEvidence, EvidenceAccessLog, InvestigationCase
from app.db.session import get_db
from app.security import UserContext, assert_case_access, get_user_context, require_write_access

router = APIRouter(prefix="/evidence", tags=["Digital Evidence Vault"])

ALLOWED_EXTENSIONS = {".pdf", ".csv", ".json", ".xlsx", ".txt", ".md", ".png", ".jpg", ".jpeg", ".doc", ".docx"}
_SAFE_NAME_RE = re.compile(r"[^A-Za-z0-9._-]+")


def _vault_dir() -> str:
    path = os.path.abspath(settings.EVIDENCE_STORAGE_DIR)
    os.makedirs(path, exist_ok=True)
    return path


def _serialize(ev: DigitalEvidence) -> dict:
    return {
        "evidence_id": ev.evidence_id,
        "case_id": ev.case_id,
        "account_id": ev.account_id,
        "txn_id": ev.txn_id,
        "filename": ev.filename,
        "content_type": ev.content_type,
        "file_size_bytes": ev.file_size_bytes,
        "sha256_hash": ev.sha256_hash,
        "description": ev.description,
        "tags": ev.tags_json or [],
        "ai_extraction": ev.ai_extraction_json,
        "uploaded_by": ev.uploaded_by,
        "created_at": ev.created_at.isoformat() if ev.created_at else None,
    }


@router.post("/upload")
async def upload_evidence(
    file: UploadFile = File(...),
    case_id: Optional[str] = Form(default=None),
    account_id: Optional[str] = Form(default=None),
    txn_id: Optional[str] = Form(default=None),
    description: str = Form(default=""),
    tags: str = Form(default=""),
    db: Session = Depends(get_db),
    user: UserContext = Depends(require_write_access),
):
    raw_name = os.path.basename(file.filename or "evidence.bin")
    ext = os.path.splitext(raw_name)[1].lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"File type '{ext}' not permitted. Allowed: {', '.join(sorted(ALLOWED_EXTENSIONS))}.",
        )

    case_obj = None
    if case_id:
        case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == case_id).first()
        if not case_obj:
            raise HTTPException(status_code=404, detail=f"Case '{case_id}' not found.")
        assert_case_access(user, case_id, case_obj.allowed_roles_json)

    data = await file.read()
    max_bytes = settings.MAX_UPLOAD_MB * 1024 * 1024
    if not data:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(data) > max_bytes:
        raise HTTPException(status_code=413, detail=f"File exceeds {settings.MAX_UPLOAD_MB} MB limit.")

    digest = hashlib.sha256(data).hexdigest()
    evidence_id = f"EVID_{uuid.uuid4().hex[:8].upper()}"
    safe_name = _SAFE_NAME_RE.sub("_", raw_name)
    # Content-addressed immutable file storage (never overwrites or alters original bytes)
    stored_path = os.path.join(_vault_dir(), f"{digest}_{evidence_id}{ext}")
    if not os.path.exists(stored_path):
        with open(stored_path, "wb") as fh:
            fh.write(data)

    tag_list = [t.strip() for t in tags.split(",") if t.strip()]
    ev = DigitalEvidence(
        evidence_id=evidence_id,
        case_id=case_id or None,
        account_id=(account_id or "").strip() or None,
        txn_id=(txn_id or "").strip() or None,
        filename=safe_name,
        content_type=file.content_type or "application/octet-stream",
        file_size_bytes=len(data),
        sha256_hash=digest,
        storage_path=stored_path,
        description=description.strip() or None,
        tags_json=tag_list,
        ai_extraction_json=extract_document(data, file.content_type or "", safe_name),
        uploaded_by=user.user_id,
    )
    db.add(ev)
    db.add(EvidenceAccessLog(
        evidence_id=evidence_id,
        actor=user.user_id,
        action="UPLOAD",
        notes=f"Uploaded '{safe_name}' ({len(data)} bytes, SHA-256 {digest[:16]}…).",
    ))

    if case_obj:
        last = db.query(AuditLog).filter(AuditLog.case_id == case_id).order_by(AuditLog.id.desc()).first()
        prev_hash = last.verification_hash if last else GENESIS_HASH
        actor = f"ComplianceOfficer ({user.user_id})"
        action = "EVIDENCE_UPLOADED"
        ts = datetime.datetime.utcnow()
        payload = {"evidence_id": evidence_id, "filename": safe_name, "sha256_hash": digest, "bytes": len(data)}
        db.add(AuditLog(
            case_id=case_id,
            alert_id=case_obj.alert_id,
            actor=actor,
            action_type=action,
            description=f"Attached digital evidence {evidence_id} ({safe_name}, SHA-256 {digest[:12]}…).",
            input_payload={"filename": safe_name},
            output_payload=payload,
            execution_time_ms=0.0,
            verification_hash=entry_hash(actor, action, ts, payload, prev_hash),
            prev_hash=prev_hash,
            timestamp=ts,
        ))

    db.commit()
    return _serialize(ev)


@router.get("")
def list_evidence(
    case_id: Optional[str] = None,
    account_id: Optional[str] = None,
    txn_id: Optional[str] = None,
    limit: int = Query(default=100, ge=1, le=200),
    db: Session = Depends(get_db),
    user: UserContext = Depends(get_user_context),
):
    q = db.query(DigitalEvidence)
    if case_id:
        case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == case_id).first()
        if case_obj:
            assert_case_access(user, case_id, case_obj.allowed_roles_json)
        q = q.filter(DigitalEvidence.case_id == case_id)
    if account_id:
        q = q.filter(DigitalEvidence.account_id == account_id)
    if txn_id:
        q = q.filter(DigitalEvidence.txn_id == txn_id)
    rows: List[DigitalEvidence] = q.order_by(DigitalEvidence.created_at.desc()).limit(limit).all()
    # Filter out evidence linked to unauthorized cases
    visible = [r for r in rows if not r.case_id or user.can_access_case(r.case_id)]
    return [_serialize(r) for r in visible]


@router.get("/{evidence_id}/download")
def download_evidence(
    evidence_id: str,
    db: Session = Depends(get_db),
    user: UserContext = Depends(get_user_context),
):
    ev = db.query(DigitalEvidence).filter(DigitalEvidence.evidence_id == evidence_id).first()
    if not ev:
        raise HTTPException(status_code=404, detail="Evidence item not found.")
    if ev.case_id:
        case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == ev.case_id).first()
        assert_case_access(user, ev.case_id, case_obj.allowed_roles_json if case_obj else None)

    if not os.path.exists(ev.storage_path):
        raise HTTPException(status_code=404, detail="Underlying evidence file missing from storage.")

    # Verify cryptographic integrity before serving
    with open(ev.storage_path, "rb") as fh:
        actual_hash = hashlib.sha256(fh.read()).hexdigest()
    if actual_hash != ev.sha256_hash:
        raise HTTPException(status_code=500, detail="Evidence integrity verification failed: SHA-256 mismatch.")

    db.add(EvidenceAccessLog(
        evidence_id=evidence_id,
        actor=user.user_id,
        action="DOWNLOAD",
        notes=f"Downloaded and SHA-256 verified ({actual_hash[:16]}…).",
    ))
    db.commit()
    return FileResponse(ev.storage_path, media_type=ev.content_type, filename=ev.filename)


@router.get("/{evidence_id}/history")
def get_evidence_history(
    evidence_id: str,
    db: Session = Depends(get_db),
    user: UserContext = Depends(get_user_context),
):
    ev = db.query(DigitalEvidence).filter(DigitalEvidence.evidence_id == evidence_id).first()
    if not ev:
        raise HTTPException(status_code=404, detail="Evidence item not found.")
    if ev.case_id:
        case_obj = db.query(InvestigationCase).filter(InvestigationCase.case_id == ev.case_id).first()
        assert_case_access(user, ev.case_id, case_obj.allowed_roles_json if case_obj else None)

    logs = (
        db.query(EvidenceAccessLog)
        .filter(EvidenceAccessLog.evidence_id == evidence_id)
        .order_by(EvidenceAccessLog.timestamp.desc())
        .all()
    )
    return {
        "evidence": _serialize(ev),
        "access_history": [
            {
                "id": l.id,
                "actor": l.actor,
                "action": l.action,
                "notes": l.notes,
                "timestamp": l.timestamp.isoformat() if l.timestamp else None,
            }
            for l in logs
        ],
    }
