"""Module A API: Transaction Explorer & Multi-Format Data Ingestion."""
import datetime
import json
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.config import settings
from app.db.models import IngestionBatch, Transaction
from app.db.session import get_db
from app.security import UserContext, get_user_context, require_write_access
from app.services.ingestion import (
    SyntheticSushevaConnector,
    commit_normalized_records,
    validate_and_normalize,
)
from app.services.money import fmt_money, to_decimal

router = APIRouter(tags=["Transactions & Ingestion"])


@router.get("/transactions")
def list_transactions(
    account_id: Optional[str] = None,
    txn_type: Optional[str] = None,
    institution: Optional[str] = None,
    source_dataset: Optional[str] = None,
    min_amount: Optional[float] = None,
    max_amount: Optional[float] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    search: Optional[str] = None,
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
):
    q = db.query(Transaction)
    if account_id:
        q = q.filter(or_(Transaction.sender_account_id == account_id, Transaction.receiver_account_id == account_id))
    if txn_type:
        q = q.filter(Transaction.txn_type == txn_type.upper())
    if institution:
        q = q.filter(Transaction.source_institution.ilike(f"%{institution}%"))
    if source_dataset:
        q = q.filter(Transaction.source_dataset == source_dataset)
    if min_amount is not None:
        q = q.filter(Transaction.amount >= min_amount)
    if max_amount is not None:
        q = q.filter(Transaction.amount <= max_amount)
    if start_date:
        try:
            q = q.filter(Transaction.timestamp >= datetime.datetime.fromisoformat(start_date))
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Invalid start_date ISO format.") from exc
    if end_date:
        try:
            q = q.filter(Transaction.timestamp <= datetime.datetime.fromisoformat(end_date))
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Invalid end_date ISO format.") from exc
    if search:
        term = f"%{search.strip()}%"
        q = q.filter(
            or_(
                Transaction.txn_id.ilike(term),
                Transaction.sender_account_id.ilike(term),
                Transaction.receiver_account_id.ilike(term),
                Transaction.payment_reference.ilike(term),
                Transaction.source_institution.ilike(term),
            )
        )

    total = q.count()
    rows = q.order_by(Transaction.timestamp.desc()).offset(offset).limit(limit).all()
    return {
        "total": total,
        "limit": limit,
        "offset": offset,
        "transactions": [
            {
                "txn_id": t.txn_id,
                "sender_account_id": t.sender_account_id,
                "receiver_account_id": t.receiver_account_id,
                "amount": fmt_money(to_decimal(t.amount)),
                "currency": t.currency,
                "txn_type": t.txn_type,
                "channel": t.channel,
                "timestamp": t.timestamp.isoformat() if t.timestamp else None,
                "payment_reference": t.payment_reference,
                "source_institution": t.source_institution or "Susheva Bank",
                "txn_status": t.txn_status or "COMPLETED",
                "source_dataset": t.source_dataset or "SYNTHETIC_SEED",
                "evidence_ref": t.evidence_ref,
            }
            for t in rows
        ],
    }


async def _read_upload_bounded(file: UploadFile) -> bytes:
    max_bytes = settings.MAX_UPLOAD_MB * 1024 * 1024
    data = await file.read()
    if len(data) > max_bytes:
        raise HTTPException(status_code=413, detail=f"File exceeds maximum size of {settings.MAX_UPLOAD_MB} MB.")
    if not data:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    return data


@router.post("/ingestion/preview")
async def preview_transaction_upload(
    file: UploadFile = File(...),
    column_mapping_json: Optional[str] = Form(default=None),
    institution_name: str = Form(default="Susheva Bank"),
    db: Session = Depends(get_db),
    _user: UserContext = Depends(get_user_context),
):
    """Validate and preview a CSV, JSON, or Excel (.xlsx) upload without writing to the database."""
    content = await _read_upload_bounded(file)
    mapping = None
    if column_mapping_json:
        try:
            mapping = json.loads(column_mapping_json)
        except json.JSONDecodeError as exc:
            raise HTTPException(status_code=400, detail="Invalid column_mapping_json.") from exc
    try:
        res = validate_and_normalize(
            db,
            filename=file.filename or "upload.csv",
            content=content,
            column_mapping=mapping,
            default_institution=institution_name,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    res.pop("normalized_records", None)
    return res


@router.post("/ingestion/import")
async def import_transaction_upload(
    file: UploadFile = File(...),
    column_mapping_json: Optional[str] = Form(default=None),
    institution_name: str = Form(default="Susheva Bank"),
    source_dataset: Optional[str] = Form(default=None),
    db: Session = Depends(get_db),
    user: UserContext = Depends(require_write_access),
):
    """Validate and import normalized transactions into the ledger while logging any skipped invalid rows."""
    content = await _read_upload_bounded(file)
    mapping = None
    if column_mapping_json:
        try:
            mapping = json.loads(column_mapping_json)
        except json.JSONDecodeError as exc:
            raise HTTPException(status_code=400, detail="Invalid column_mapping_json.") from exc
    try:
        validated = validate_and_normalize(
            db,
            filename=file.filename or "upload.csv",
            content=content,
            column_mapping=mapping,
            default_institution=institution_name,
            source_dataset=source_dataset,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return commit_normalized_records(
        db,
        validation_result=validated,
        uploaded_by=user.user_id,
        institution_name=institution_name,
    )


@router.get("/ingestion/batches")
def list_ingestion_batches(
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
):
    rows = db.query(IngestionBatch).order_by(IngestionBatch.created_at.desc()).limit(limit).all()
    return [
        {
            "batch_id": b.batch_id,
            "source_name": b.source_name,
            "file_format": b.file_format,
            "institution_name": b.institution_name,
            "uploaded_by": b.uploaded_by,
            "total_rows": b.total_rows,
            "imported_rows": b.imported_rows,
            "duplicate_rows": b.duplicate_rows,
            "invalid_rows": b.invalid_rows,
            "status": b.status,
            "validation_errors": b.validation_errors_json or [],
            "created_at": b.created_at.isoformat() if b.created_at else None,
        }
        for b in rows
    ]


@router.post("/ingestion/connector/sync")
def sync_synthetic_bank_connector(
    db: Session = Depends(get_db),
    user: UserContext = Depends(require_write_access),
):
    """
    Runs the synthetic Susheva Bank API connector demonstration.
    Demonstrates the authorized banking API ingestion interface with realistic synthetic transactions.
    """
    connector = SyntheticSushevaConnector()
    rows = connector.fetch_transactions(since=datetime.datetime.utcnow() - datetime.timedelta(hours=2))
    payload = json.dumps(rows).encode("utf-8")
    validated = validate_and_normalize(
        db,
        filename="susheva_demo_connector.json",
        content=payload,
        default_institution="Susheva Bank (Synthetic Demo Feed)",
    )
    res = commit_normalized_records(
        db,
        validation_result=validated,
        uploaded_by=user.user_id,
        institution_name="Susheva Bank (Synthetic Demo Feed)",
    )
    res["connector_notice"] = (
        "Synthetic demonstration feed ingested via BankConnectorInterface. "
        "No live core-banking or NPCI API was contacted."
    )
    res["sample_origin_txn_id"] = rows[0]["txn_id"] if rows else None
    return res
