from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.db.models import Account, Alert, Customer, InvestigationCase, Transaction
from app.db.session import get_db
from app.services.graph_store import financial_graph_store

router = APIRouter(prefix="/entities", tags=["Entity Explorer"])


@router.get("/{entity_id}")
def get_entity(entity_id: str, db: Session = Depends(get_db)):
    """Return an account or customer and a bounded ledger/network context for analyst review."""
    account = db.query(Account).filter(Account.account_id == entity_id).first()
    customer = db.query(Customer).filter(Customer.customer_id == entity_id).first()
    if account and not customer:
        customer = db.query(Customer).filter(Customer.customer_id == account.customer_id).first()
    if customer:
        accounts = db.query(Account).filter(Account.customer_id == customer.customer_id).all()
    elif account:
        accounts = [account]
    else:
        raise HTTPException(status_code=404, detail="No customer or account matches this identifier.")

    account_ids = [row.account_id for row in accounts]
    txn_query = db.query(Transaction).filter(
        or_(Transaction.sender_account_id.in_(account_ids), Transaction.receiver_account_id.in_(account_ids))
    ) if account_ids else db.query(Transaction).filter(False)
    txn_count = txn_query.count()
    transactions = txn_query.order_by(Transaction.timestamp.desc()).limit(100).all()

    alerts = db.query(Alert).filter(
        or_(Alert.entity_id.in_(account_ids), Alert.entity_id == (customer.customer_id if customer else entity_id))
    ).order_by(Alert.created_at.desc()).limit(100).all()
    alert_ids = [row.alert_id for row in alerts]
    cases = db.query(InvestigationCase).filter(InvestigationCase.alert_id.in_(alert_ids)).order_by(InvestigationCase.created_at.desc()).all() if alert_ids else []

    financial_graph_store.build_graph(db)
    graph_target = account.account_id if account else (account_ids[0] if account_ids else None)
    network = financial_graph_store.analyze_entity_subgraph(graph_target, max_hops=2) if graph_target else {}
    return {
        "customer": None if not customer else {
            "customer_id": customer.customer_id, "full_name": customer.full_name,
            "risk_tier": customer.risk_tier, "kyc_status": customer.kyc_status,
            "occupation": customer.occupation, "country": customer.country,
            "is_pep": customer.is_pep, "is_sanctioned": customer.is_sanctioned,
        },
        "accounts": [{"account_id": a.account_id, "account_type": a.account_type,
            "balance": a.balance, "currency": a.currency, "status": a.status,
            "opened_at": a.opened_at.isoformat() if a.opened_at else None} for a in accounts],
        "transactions": [{"txn_id": t.txn_id, "sender_account_id": t.sender_account_id,
            "receiver_account_id": t.receiver_account_id, "amount": t.amount, "currency": t.currency,
            "txn_type": t.txn_type, "channel": t.channel,
            "timestamp": t.timestamp.isoformat() if t.timestamp else None} for t in transactions],
        "transaction_count": txn_count,
        "transactions_truncated": txn_count > len(transactions),
        "alerts": [{"alert_id": a.alert_id, "entity_id": a.entity_id, "alert_type": a.alert_type,
            "severity": a.severity, "status": a.status, "trigger_reason": a.trigger_reason,
            "created_at": a.created_at.isoformat() if a.created_at else None} for a in alerts],
        "cases": [{"case_id": c.case_id, "alert_id": c.alert_id, "status": c.status,
            "risk_band": c.final_risk_band, "decision": c.final_decision,
            "created_at": c.created_at.isoformat() if c.created_at else None} for c in cases],
        "network": network,
    }
