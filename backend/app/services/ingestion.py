"""
Module A: Transaction Data Ingestion & Schema Normalization.

Supports CSV, JSON, Excel (.xlsx), and a modular BankConnectorInterface (with a clearly
labeled synthetic Susheva Bank demonstration connector — not a live core-banking link).
"""
import abc
import csv
import datetime
import io
import json
import uuid
from decimal import Decimal
from typing import Any, Dict, List, Optional, Tuple

from openpyxl import load_workbook
from sqlalchemy.orm import Session

from app.db.models import Account, Customer, IngestionBatch, Transaction
from app.services.graph_store import financial_graph_store
from app.services.money import fmt_money, parse_strict_positive_decimal, to_decimal


# Canonical field aliases for automatic multi-bank schema mapping
FIELD_ALIASES: Dict[str, List[str]] = {
    "txn_id": ["txn_id", "transaction_id", "id", "tx_id", "ref_no", "tran_id"],
    "sender_account": [
        "sender_account", "sender_account_id", "from_account", "debit_account",
        "source_account", "payer_account", "remitter_account", "sender",
    ],
    "receiver_account": [
        "receiver_account", "receiver_account_id", "to_account", "credit_account",
        "destination_account", "payee_account", "beneficiary_account", "receiver",
    ],
    "amount": ["amount", "txn_amount", "transaction_amount", "value", "amount_inr", "debit_amount"],
    "currency": ["currency", "ccy", "curr"],
    "timestamp": ["timestamp", "txn_time", "transaction_date", "date", "value_date", "datetime", "created_at"],
    "txn_type": ["txn_type", "transaction_type", "type", "mode", "payment_mode", "payment_format"],
    "channel": ["channel", "payment_channel", "medium"],
    "payment_reference": ["payment_reference", "utr", "rrn", "reference", "ref", "upi_ref", "narration"],
    "source_institution": ["source_institution", "institution", "bank", "bank_name", "psp", "from_bank"],
    "txn_status": ["txn_status", "status", "state"],
    "evidence_ref": ["evidence_ref", "evidence_id", "complaint_ref"],
}

REQUIRED_CANONICAL = ("sender_account", "receiver_account", "amount", "timestamp")

INR_FX_RATES: Dict[str, Decimal] = {
    "INR": Decimal("1.00"),
    "USD": Decimal("83.50"),
    "EUR": Decimal("90.20"),
    "GBP": Decimal("106.00"),
    "AED": Decimal("22.73"),
    "SGD": Decimal("62.10"),
}

TIMESTAMP_FORMATS = (
    "%Y-%m-%d %H:%M:%S",
    "%Y-%m-%dT%H:%M:%S",
    "%Y-%m-%dT%H:%M:%S.%f",
    "%Y-%m-%dT%H:%M:%SZ",
    "%Y-%m-%d %H:%M",
    "%Y/%m/%d %H:%M:%S",
    "%Y/%m/%d %H:%M",
    "%d-%m-%Y %H:%M:%S",
    "%d-%m-%Y %H:%M",
    "%d/%m/%Y %H:%M:%S",
    "%d/%m/%Y %H:%M",
    "%Y-%m-%d",
    "%d-%m-%Y",
    "%d/%m/%Y",
)


def parse_timestamp(raw: Any) -> datetime.datetime:
    if isinstance(raw, datetime.datetime):
        return raw.replace(tzinfo=None)
    if isinstance(raw, datetime.date):
        return datetime.datetime(raw.year, raw.month, raw.day)
    text = str(raw or "").strip()
    if not text:
        raise ValueError("Timestamp is missing.")
    # Handle trailing timezone offsets cleanly
    try:
        iso = text.replace("Z", "+00:00")
        dt = datetime.datetime.fromisoformat(iso)
        return dt.replace(tzinfo=None)
    except ValueError:
        pass
    for fmt in TIMESTAMP_FORMATS:
        try:
            return datetime.datetime.strptime(text, fmt)
        except ValueError:
            continue
    raise ValueError(f"Unrecognized timestamp format: {text!r}")


def _extract_raw_rows(filename: str, content: bytes) -> Tuple[str, List[str], List[Dict[str, Any]]]:
    lower = filename.lower()
    if lower.endswith(".csv"):
        text = content.decode("utf-8-sig", errors="replace")
        reader = csv.DictReader(io.StringIO(text))
        headers = list(reader.fieldnames or [])
        rows = [dict(r) for r in reader]
        return "CSV", headers, rows

    if lower.endswith(".json"):
        parsed = json.loads(content.decode("utf-8-sig"))
        if isinstance(parsed, dict):
            rows = parsed.get("transactions") or parsed.get("records") or parsed.get("data") or []
        elif isinstance(parsed, list):
            rows = parsed
        else:
            raise ValueError("JSON upload must be a list of transaction objects or contain a 'transactions' array.")
        headers = sorted({k for r in rows if isinstance(r, dict) for k in r.keys()})
        return "JSON", headers, [r for r in rows if isinstance(r, dict)]

    if lower.endswith(".xlsx"):
        wb = load_workbook(io.BytesIO(content), read_only=True, data_only=True)
        ws = wb.active
        it = ws.iter_rows(values_only=True)
        first = next(it, None)
        if not first:
            return "XLSX", [], []
        headers = [str(c).strip() if c is not None else f"col_{i}" for i, c in enumerate(first)]
        rows = []
        for vals in it:
            if all(v is None or str(v).strip() == "" for v in vals):
                continue
            rows.append({headers[i]: vals[i] if i < len(vals) else None for i in range(len(headers))})
        wb.close()
        return "XLSX", headers, rows

    raise ValueError("Unsupported file format. Upload .csv, .json, or .xlsx files.")


def auto_detect_mapping(headers: List[str], overrides: Optional[Dict[str, str]] = None) -> Dict[str, Optional[str]]:
    lower_map = {h.strip().lower(): h for h in headers}
    mapping: Dict[str, Optional[str]] = {}
    for canonical, aliases in FIELD_ALIASES.items():
        if overrides and overrides.get(canonical):
            mapping[canonical] = overrides[canonical]
            continue
        found = None
        for alias in aliases:
            if alias in lower_map:
                found = lower_map[alias]
                break
        mapping[canonical] = found
    return mapping


def validate_and_normalize(
    db: Session,
    filename: str,
    content: bytes,
    column_mapping: Optional[Dict[str, str]] = None,
    default_institution: str = "Susheva Bank",
    source_dataset: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Validate and normalize an uploaded file without mutating the database.
    Returns full validation error breakdown so investigators can inspect before importing.
    """
    fmt, headers, raw_rows = _extract_raw_rows(filename, content)
    mapping = auto_detect_mapping(headers, column_mapping)
    missing_required_cols = [c for c in REQUIRED_CANONICAL if not mapping.get(c)]

    existing_ids = {row[0] for row in db.query(Transaction.txn_id).all()}
    seen_in_file = set()
    dataset_label = source_dataset or f"INGEST_{uuid.uuid4().hex[:8].upper()}"

    valid_records: List[Dict[str, Any]] = []
    errors: List[Dict[str, Any]] = []
    duplicate_count = 0

    for idx, row in enumerate(raw_rows, start=1):
        def get_field(canonical: str) -> Any:
            col = mapping.get(canonical)
            return row.get(col) if col else None

        row_errors: List[str] = []
        sender = str(get_field("sender_account") or "").strip()
        receiver = str(get_field("receiver_account") or "").strip()
        if not sender:
            row_errors.append("Missing sender_account.")
        if not receiver:
            row_errors.append("Missing receiver_account.")

        amount_dec = None
        try:
            amount_dec = parse_strict_positive_decimal(get_field("amount"))
        except ValueError as exc:
            row_errors.append(str(exc))

        ts = None
        try:
            ts = parse_timestamp(get_field("timestamp"))
        except ValueError as exc:
            row_errors.append(str(exc))

        raw_ccy = str(get_field("currency") or "INR").strip().upper()
        if raw_ccy not in INR_FX_RATES:
            row_errors.append(f"Unsupported currency '{raw_ccy}' (supported: {', '.join(sorted(INR_FX_RATES))}).")

        raw_txn_id = str(get_field("txn_id") or "").strip()
        txn_id = raw_txn_id or f"ING_{dataset_label[-6:]}_{idx:05d}"

        if row_errors:
            errors.append({"row_number": idx, "txn_id": raw_txn_id or None, "errors": row_errors, "raw": {k: str(v) for k, v in list(row.items())[:8]}})
            continue

        if txn_id in existing_ids or txn_id in seen_in_file:
            duplicate_count += 1
            errors.append({
                "row_number": idx,
                "txn_id": txn_id,
                "errors": [f"Duplicate transaction ID '{txn_id}' already exists."],
                "is_duplicate": True,
            })
            continue
        seen_in_file.add(txn_id)

        fx_rate = INR_FX_RATES[raw_ccy]
        normalized_inr = to_decimal(amount_dec * fx_rate)

        txn_type = str(get_field("txn_type") or "UPI").strip().upper()
        channel = str(get_field("channel") or ("UPI" if "UPI" in txn_type else "ONLINE")).strip().upper()
        payment_ref = str(get_field("payment_reference") or "").strip() or None
        institution = str(get_field("source_institution") or default_institution).strip() or default_institution
        status = str(get_field("txn_status") or "COMPLETED").strip().upper()
        evidence_ref = str(get_field("evidence_ref") or "").strip() or None

        valid_records.append({
            "txn_id": txn_id,
            "sender_account_id": sender,
            "receiver_account_id": receiver,
            "amount": fmt_money(normalized_inr),
            "original_amount": fmt_money(amount_dec),
            "original_currency": raw_ccy,
            "currency": "INR",
            "timestamp": ts.isoformat(),
            "txn_type": txn_type,
            "channel": channel,
            "payment_reference": payment_ref,
            "source_institution": institution,
            "txn_status": status,
            "source_dataset": dataset_label,
            "evidence_ref": evidence_ref,
        })

    return {
        "file_format": fmt,
        "filename": filename,
        "detected_headers": headers,
        "column_mapping": mapping,
        "missing_required_columns": missing_required_cols,
        "total_rows": len(raw_rows),
        "valid_rows": len(valid_records),
        "duplicate_rows": duplicate_count,
        "invalid_rows": len(errors) - duplicate_count,
        "validation_errors": errors[:100],
        "preview_records": valid_records[:25],
        "normalized_records": valid_records,
        "source_dataset": dataset_label,
    }


def commit_normalized_records(
    db: Session,
    validation_result: Dict[str, Any],
    uploaded_by: str = "analyst",
    institution_name: str = "Susheva Bank",
) -> Dict[str, Any]:
    """Persist validated normalized records cleanly with provenance & IngestionBatch summary."""
    records = validation_result.get("normalized_records") or []
    batch_id = validation_result.get("source_dataset") or f"BATCH_{uuid.uuid4().hex[:8].upper()}"

    existing_accounts = {a[0] for a in db.query(Account.account_id).all()}
    existing_customers = {c[0] for c in db.query(Customer.customer_id).all()}

    new_customers: List[Customer] = []
    new_accounts: List[Account] = []
    new_txns: List[Transaction] = []

    for rec in records:
        for acc_id in (rec["sender_account_id"], rec["receiver_account_id"]):
            if acc_id not in existing_accounts:
                cust_id = f"CUST_ING_{acc_id[-12:]}"
                if cust_id not in existing_customers:
                    new_customers.append(Customer(
                        customer_id=cust_id,
                        full_name=f"Imported Account Holder ({acc_id})",
                        email=f"{cust_id.lower()}@imported.susheva.local",
                        risk_tier="MEDIUM",
                        kyc_status="PENDING",
                        occupation="Imported via dataset ingestion",
                        country="IN",
                        is_pep=False,
                        is_sanctioned=False,
                        kyc_notes=f"Auto-provisioned during ingestion batch {batch_id} ({rec['source_institution']}).",
                    ))
                    existing_customers.add(cust_id)
                new_accounts.append(Account(
                    account_id=acc_id,
                    customer_id=cust_id,
                    account_type="CHECKING",
                    balance=0.0,
                    currency="INR",
                    opened_at=datetime.datetime.utcnow(),
                    status="ACTIVE",
                ))
                existing_accounts.add(acc_id)

        new_txns.append(Transaction(
            txn_id=rec["txn_id"],
            sender_account_id=rec["sender_account_id"],
            receiver_account_id=rec["receiver_account_id"],
            amount=float(to_decimal(rec["amount"])),
            currency=rec["currency"],
            txn_type=rec["txn_type"],
            channel=rec["channel"],
            timestamp=datetime.datetime.fromisoformat(rec["timestamp"]),
            payment_reference=rec.get("payment_reference"),
            source_institution=rec.get("source_institution") or institution_name,
            txn_status=rec.get("txn_status") or "COMPLETED",
            source_dataset=batch_id,
            evidence_ref=rec.get("evidence_ref"),
            is_fraud_injected=False,
            fraud_pattern_type="IMPORTED",
        ))

    if new_customers:
        db.bulk_save_objects(new_customers)
    if new_accounts:
        db.bulk_save_objects(new_accounts)
    if new_txns:
        db.bulk_save_objects(new_txns)

    batch = IngestionBatch(
        batch_id=batch_id,
        source_name=validation_result.get("filename", "upload"),
        file_format=validation_result.get("file_format", "CSV"),
        institution_name=institution_name,
        uploaded_by=uploaded_by,
        total_rows=validation_result.get("total_rows", 0),
        imported_rows=len(new_txns),
        duplicate_rows=validation_result.get("duplicate_rows", 0),
        invalid_rows=validation_result.get("invalid_rows", 0),
        validation_errors_json=validation_result.get("validation_errors", [])[:50],
        column_mapping_json=validation_result.get("column_mapping"),
        status="COMPLETED" if new_txns else "NO_VALID_ROWS",
    )
    db.add(batch)
    db.commit()

    financial_graph_store.invalidate()

    return {
        "batch_id": batch.batch_id,
        "source_name": batch.source_name,
        "file_format": batch.file_format,
        "total_rows": batch.total_rows,
        "imported_rows": batch.imported_rows,
        "duplicate_rows": batch.duplicate_rows,
        "invalid_rows": batch.invalid_rows,
        "new_accounts_provisioned": len(new_accounts),
        "status": batch.status,
        "validation_errors": batch.validation_errors_json or [],
    }


# ---------------------------------------------------------------------------
# Modular Authorized Banking API Integration Seam (Demo Adapter Included)
# ---------------------------------------------------------------------------

class BankConnectorInterface(abc.ABC):
    """Contract for authorized banking / NPCI / UPI API integrations."""

    @abc.abstractmethod
    def fetch_transactions(self, since: datetime.datetime, limit: int = 50) -> List[Dict[str, Any]]:
        """Retrieve authorized transactions from an institution feed."""


class SyntheticSushevaConnector(BankConnectorInterface):
    """
    Synthetic demonstration connector simulating an authorized bank API feed.
    Clearly labeled as synthetic — does NOT connect to live banking infrastructure.
    """

    def fetch_transactions(self, since: datetime.datetime, limit: int = 10) -> List[Dict[str, Any]]:
        run_tag = uuid.uuid4().hex[:6].upper()
        base = since.replace(microsecond=0)
        # Constructs a realistic 3-hop UPI fraud split + consolidation scenario for immediate demo testing.
        return [
            {
                "txn_id": f"API_DEMO_{run_tag}_01",
                "sender_account": f"SB_VICTIM_{run_tag}",
                "receiver_account": f"SB_MULE_A_{run_tag}",
                "amount": "150000.00",
                "currency": "INR",
                "timestamp": (base + datetime.timedelta(minutes=5)).isoformat(),
                "txn_type": "UPI",
                "channel": "UPI",
                "payment_reference": f"UTR{run_tag}001",
                "source_institution": "Susheva Bank (Synthetic Demo Feed)",
                "txn_status": "COMPLETED",
            },
            {
                "txn_id": f"API_DEMO_{run_tag}_02",
                "sender_account": f"SB_MULE_A_{run_tag}",
                "receiver_account": f"SB_LAYER_1_{run_tag}",
                "amount": "85000.00",
                "currency": "INR",
                "timestamp": (base + datetime.timedelta(minutes=22)).isoformat(),
                "txn_type": "IMPS",
                "channel": "ONLINE",
                "payment_reference": f"UTR{run_tag}002",
                "source_institution": "Susheva Bank (Synthetic Demo Feed)",
                "txn_status": "COMPLETED",
            },
            {
                "txn_id": f"API_DEMO_{run_tag}_03",
                "sender_account": f"SB_MULE_A_{run_tag}",
                "receiver_account": f"SB_LAYER_2_{run_tag}",
                "amount": "60000.00",
                "currency": "INR",
                "timestamp": (base + datetime.timedelta(minutes=34)).isoformat(),
                "txn_type": "UPI",
                "channel": "UPI",
                "payment_reference": f"UTR{run_tag}003",
                "source_institution": "Susheva Bank (Synthetic Demo Feed)",
                "txn_status": "COMPLETED",
            },
            {
                "txn_id": f"API_DEMO_{run_tag}_04",
                "sender_account": f"SB_LAYER_1_{run_tag}",
                "receiver_account": f"SB_CONSOL_{run_tag}",
                "amount": "82000.00",
                "currency": "INR",
                "timestamp": (base + datetime.timedelta(minutes=68)).isoformat(),
                "txn_type": "NEFT",
                "channel": "ONLINE",
                "payment_reference": f"UTR{run_tag}004",
                "source_institution": "Partner NBFC (Synthetic Demo Feed)",
                "txn_status": "COMPLETED",
            },
            {
                "txn_id": f"API_DEMO_{run_tag}_05",
                "sender_account": f"SB_LAYER_2_{run_tag}",
                "receiver_account": f"SB_CONSOL_{run_tag}",
                "amount": "58000.00",
                "currency": "INR",
                "timestamp": (base + datetime.timedelta(minutes=75)).isoformat(),
                "txn_type": "IMPS",
                "channel": "ONLINE",
                "payment_reference": f"UTR{run_tag}005",
                "source_institution": "Partner PSP (Synthetic Demo Feed)",
                "txn_status": "COMPLETED",
            },
        ][:limit]
