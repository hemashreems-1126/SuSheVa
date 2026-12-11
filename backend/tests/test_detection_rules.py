"""The two rules added after the shifted-data stress test: third-party cash structuring and layering chains.
Each test uses its own throw-away database so the shared demo data is untouched."""
import datetime

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db.models import Transaction
from app.db.session import Base
from app.services.monitor import TransactionMonitor

T0 = datetime.datetime(2026, 11, 1, 9, 0)


def _db(txns):
    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine)
    db = sessionmaker(bind=engine)()
    for i, (s, r, amt, typ, hours) in enumerate(txns):
        db.add(Transaction(txn_id=f"T{i:03d}", sender_account_id=s, receiver_account_id=r, amount=amt,
                           currency="INR", txn_type=typ, channel="BRANCH", timestamp=T0 + datetime.timedelta(hours=hours)))
    db.commit()
    return db


def _alerts(txns, kind):
    alerts = TransactionMonitor().scan_and_generate_alerts(_db(txns))
    return [a for a in alerts if a.alert_type == kind]


def test_three_people_depositing_cash_over_days_is_structuring():
    # ₹38k–₹44k: below the old ₹45k band, spread over five days, three different depositors.
    txns = [("P1", "MULE", 41000.0, "CASH_DEPOSIT", 0), ("P2", "MULE", 38500.0, "CASH_DEPOSIT", 40),
            ("P3", "MULE", 44000.0, "CASH_DEPOSIT", 110)]
    hits = _alerts(txns, "STRUCTURING")
    assert [a.entity_id for a in hits] == ["MULE"]
    assert hits[0].features_json["distinct_depositors"] == 3


def test_a_shop_depositing_its_own_takings_is_not_structuring():
    txns = [("SHOP", "SHOP", 41000.0 + i, "CASH_DEPOSIT", 24 * i) for i in range(5)]
    assert _alerts(txns, "STRUCTURING") == []


def test_slow_layering_chain_is_caught():
    # Hops 5–9 hours apart: invisible to the 2-hour pass-through rule.
    txns = [("A", "B", 90000.0, "NEFT", 0), ("B", "C", 88000.0, "NEFT", 6), ("C", "D", 85500.0, "NEFT", 13),
            ("D", "E", 84000.0, "NEFT", 22)]
    hits = {a.entity_id for a in _alerts(txns, "LAYERING")}
    assert {"B", "C"} <= hits


def test_one_slow_forward_like_rent_is_not_a_chain():
    txns = [("FLAT1", "PAYER", 30000.0, "UPI", 0), ("PAYER", "LANDLORD", 29500.0, "IMPS", 5)]
    assert _alerts(txns, "LAYERING") == []
