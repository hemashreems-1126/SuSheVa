"""Comprehensive tests for Modules A–P: ingestion, Decimal fund-flow conservation, cycles, risk,
multi-model anomalies, hidden networks, cross-case RBAC, NL assistant, reports (PDF/CSV/XLSX/JSON),
evidence vault SHA-256 integrity, case workspace/collaboration, and fund recovery monitoring.
"""
import datetime
import io
import json
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from openpyxl import Workbook

from app.config import settings
from app.db.models import Account, Customer, Transaction
from app.db.session import SessionLocal, init_db
from app.main import app
from app.services.money import to_decimal


@pytest.fixture(scope="module")
def client():
    init_db()
    return TestClient(app)


def _seed_controlled_flow_scenario(tag: str = "T1"):
    """Seed an exact multi-hop split + consolidation + commingled + circular scenario for deterministic math checks."""
    db = SessionLocal()
    try:
        base = datetime.datetime(2026, 11, 1, 10, 0, 0)
        accs = [
            f"ACC_VIC_{tag}",
            f"ACC_M1_{tag}",
            f"ACC_L1_{tag}",
            f"ACC_L2_{tag}",
            f"ACC_CON_{tag}",
            f"ACC_OTHER_{tag}",
        ]
        for a in accs:
            cid = f"CUST_{a}"
            if not db.query(Customer).filter(Customer.customer_id == cid).first():
                db.add(Customer(
                    customer_id=cid,
                    full_name=f"Holder {a}",
                    email=f"{cid.lower()}@susheva.test",
                    risk_tier="HIGH" if "M1" in a else "MEDIUM",
                    occupation="Trader",
                ))
            if not db.query(Account).filter(Account.account_id == a).first():
                db.add(Account(account_id=a, customer_id=cid, account_type="CHECKING", balance=0.0, currency="INR"))

        txns = [
            # Originating fraud transfer: 100,000.00 INR
            Transaction(
                txn_id=f"TXN_ORIG_{tag}",
                sender_account_id=f"ACC_VIC_{tag}",
                receiver_account_id=f"ACC_M1_{tag}",
                amount=100000.00,
                currency="INR",
                txn_type="UPI",
                channel="UPI",
                timestamp=base,
                payment_reference=f"UTR_SHARED_{tag}",
                source_institution="Susheva Bank",
            ),
            # Commingled credit into ACC_M1 (unrelated 50,000) -> MUST trigger uncertainty flag!
            Transaction(
                txn_id=f"TXN_COMM_{tag}",
                sender_account_id=f"ACC_OTHER_{tag}",
                receiver_account_id=f"ACC_M1_{tag}",
                amount=50000.00,
                currency="INR",
                txn_type="NEFT",
                channel="ONLINE",
                timestamp=base + datetime.timedelta(minutes=5),
                source_institution="Other Bank",
            ),
            # Split from M1 -> L1 (70,000) and M1 -> L2 (50,000) = 120,000 total out > 100,000 origin!
            # Conservation MUST cap attributed outbound at <= 100,000.00!
            Transaction(
                txn_id=f"TXN_SPL1_{tag}",
                sender_account_id=f"ACC_M1_{tag}",
                receiver_account_id=f"ACC_L1_{tag}",
                amount=70000.00,
                currency="INR",
                txn_type="IMPS",
                channel="ONLINE",
                timestamp=base + datetime.timedelta(minutes=20),
                payment_reference=f"UTR_SHARED_{tag}",
                source_institution="Susheva Bank",
            ),
            Transaction(
                txn_id=f"TXN_SPL2_{tag}",
                sender_account_id=f"ACC_M1_{tag}",
                receiver_account_id=f"ACC_L2_{tag}",
                amount=50000.00,
                currency="INR",
                txn_type="UPI",
                channel="UPI",
                timestamp=base + datetime.timedelta(minutes=30),
                source_institution="Susheva Bank",
            ),
            # Consolidation: both L1 and L2 send into CON
            Transaction(
                txn_id=f"TXN_CON1_{tag}",
                sender_account_id=f"ACC_L1_{tag}",
                receiver_account_id=f"ACC_CON_{tag}",
                amount=60000.00,
                currency="INR",
                txn_type="NEFT",
                channel="ONLINE",
                timestamp=base + datetime.timedelta(minutes=50),
                source_institution="Partner Bank",
            ),
            Transaction(
                txn_id=f"TXN_CON2_{tag}",
                sender_account_id=f"ACC_L2_{tag}",
                receiver_account_id=f"ACC_CON_{tag}",
                amount=40000.00,
                currency="INR",
                txn_type="IMPS",
                channel="ONLINE",
                timestamp=base + datetime.timedelta(minutes=60),
                source_institution="Partner Bank",
            ),
            # Circular return leg: CON -> M1 at t+90m
            Transaction(
                txn_id=f"TXN_CYC_{tag}",
                sender_account_id=f"ACC_CON_{tag}",
                receiver_account_id=f"ACC_M1_{tag}",
                amount=25000.00,
                currency="INR",
                txn_type="UPI",
                channel="UPI",
                timestamp=base + datetime.timedelta(minutes=90),
                source_institution="Susheva Bank",
            ),
        ]
        for t in txns:
            if not db.query(Transaction).filter(Transaction.txn_id == t.txn_id).first():
                db.add(t)
        db.commit()
    finally:
        db.close()


def test_module_a_ingestion_csv_json_xlsx_and_validation(client):
    csv_data = (
        "transaction_id,from_account,to_account,amount,currency,timestamp,mode,utr,bank\n"
        "ING_CSV_001,SB_A1,SB_B1,12500.50,INR,2026-11-02 10:00:00,UPI,UTR001,Susheva Bank\n"
        "ING_CSV_001,SB_A1,SB_B1,12500.50,INR,2026-11-02 10:00:00,UPI,UTR001,Susheva Bank\n"  # duplicate
        "ING_CSV_BAD,SB_A1,, -50,INR,not-a-date,UPI,UTR002,Susheva Bank\n"  # invalid row
    ).encode("utf-8")

    # 1. Preview catches duplicate and invalid row without mutating DB
    prev = client.post(
        "/api/ingestion/preview",
        files={"file": ("bank_feed.csv", csv_data, "text/csv")},
        data={"institution_name": "Susheva Bank"},
    )
    assert prev.status_code == 200
    pdata = prev.json()
    assert pdata["total_rows"] == 3
    assert pdata["valid_rows"] == 1
    assert pdata["duplicate_rows"] == 1
    assert pdata["invalid_rows"] == 1
    assert len(pdata["validation_errors"]) == 2

    # 2. Import commits valid row & logs batch
    imp = client.post(
        "/api/ingestion/import",
        files={"file": ("bank_feed.csv", csv_data, "text/csv")},
        data={"institution_name": "Susheva Bank"},
    )
    assert imp.status_code == 200
    assert imp.json()["imported_rows"] == 1
    assert imp.json()["invalid_rows"] == 1

    # 3. Excel (.xlsx) upload works cleanly
    wb = Workbook()
    ws = wb.active
    ws.append(["txn_id", "sender_account", "receiver_account", "amount", "currency", "timestamp", "txn_type"])
    ws.append(["ING_XLSX_001", "SB_X1", "SB_X2", 100.00, "USD", "2026-11-03 12:30:00", "WIRE"])
    buf = io.BytesIO()
    wb.save(buf)
    xlsx_imp = client.post(
        "/api/ingestion/import",
        files={"file": ("wire_batch.xlsx", buf.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert xlsx_imp.status_code == 200
    assert xlsx_imp.json()["imported_rows"] == 1

    # 4. Synthetic bank connector demo sync works
    sync = client.post("/api/ingestion/connector/sync")
    assert sync.status_code == 200
    assert sync.json()["imported_rows"] == 5
    assert "Synthetic" in sync.json()["connector_notice"]

    # 5. Transaction Explorer returns imported records
    tx_list = client.get("/api/transactions", params={"search": "ING_XLSX_001"})
    assert tx_list.status_code == 200
    assert tx_list.json()["total"] == 1
    assert tx_list.json()["transactions"][0]["amount"] == "8350.00"  # 100 USD * 83.50 INR exact Decimal


def test_module_b_c_d_e_fund_flow_conservation_graph_cycles_and_timeline(client):
    _seed_controlled_flow_scenario("FF1")

    # Module B: Multi-layer fund flow with strict conservation & uncertainty
    res = client.post("/api/intelligence/fund-flow", json={
        "origin_txn_id": "TXN_ORIG_FF1",
        "max_hops": 4,
        "time_window_hours": 24,
        "allocation_method": "PROPORTIONAL",
    })
    assert res.status_code == 200
    data = res.json()
    summary = data["summary"]
    assert summary["original_amount"] == "100000.00"
    assert summary["conservation_verified"] is True
    # Conservation invariant: total attributed never exceeds original 100,000.00 even though 120,000 left M1!
    assert to_decimal(summary["conservation_total_accounted"]) <= Decimal("100000.00")
    assert to_decimal(summary["traced_downstream_amount"]) == Decimal("100000.00")
    assert summary["split_events_count"] >= 1
    assert summary["consolidation_events_count"] >= 1
    assert summary["has_uncertain_attributions"] is True

    # Module C: Interactive graph query with filters
    g = client.get("/api/intelligence/graph", params={"account_id": "ACC_M1_FF1", "max_hops": 2, "min_amount": 20000})
    assert g.status_code == 200
    assert g.json()["node_count"] >= 4
    assert g.json()["edge_count"] >= 4

    # Module D: Circular transaction detection catches M1 -> L1/L2 -> CON -> M1
    cyc = client.get("/api/intelligence/cycles", params={"account_id": "ACC_M1_FF1", "max_hops": 4, "window_hours": 24})
    assert cyc.status_code == 200
    assert cyc.json()["total_cycles_detected"] >= 1
    assert "caution_note" in cyc.json()["cycles"][0]

    # Module E: Chronological timeline
    tl = client.get("/api/intelligence/timeline", params={"account_id": "ACC_M1_FF1"})
    assert tl.status_code == 200
    assert tl.json()["total_events"] >= 3


def test_module_f_g_h_risk_anomalies_and_hidden_networks(client):
    _seed_controlled_flow_scenario("R1")

    # Module F: Explainable dynamic account risk
    risk = client.get("/api/intelligence/risk/ACC_M1_R1")
    assert risk.status_code == 200
    rdata = risk.json()
    assert 0.0 <= rdata["risk_score"] <= 100.0
    assert len(rdata["indicators"]) == 6
    assert "governance_notice" in rdata
    assert 0.0 <= rdata["data_completeness"] <= 1.0

    # Module G: Multi-model anomaly detection
    anom = client.post("/api/intelligence/anomalies/scan", json={"contamination": 0.08, "z_threshold": 2.0, "limit": 20})
    assert anom.status_code == 200
    assert "summary_by_technique" in anom.json()

    # Module H: Hidden network discovery
    hn = client.get("/api/intelligence/hidden-networks")
    assert hn.status_code == 200
    hdata = hn.json()
    assert "classification_legend" in hdata
    assert set(hdata["classification_legend"].keys()) == {
        "DIRECTLY_OBSERVED", "ALGORITHMICALLY_INFERRED", "REQUIRES_VERIFICATION"
    }


def test_modules_i_j_k_l_m_n_o_p_rbac_and_end_to_end_workflows(client, tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "EVIDENCE_STORAGE_DIR", str(tmp_path))
    _seed_controlled_flow_scenario("W1")
    inv_headers = {"X-User-Id": "Meera Kulkarni (SB-PO-1042)", "X-User-Role": "ADMINISTRATOR"}
    ro_headers = {"X-User-Id": "Ananya Iyer (SB-AUD-3014)", "X-User-Role": "READ_ONLY_REVIEWER"}

    # RBAC: Read-only reviewer cannot create a case
    blocked = client.post("/api/workspace/cases", json={"title": "Unauthorized case"}, headers=ro_headers)
    assert blocked.status_code == 403

    # Module M: Create two manual cases sharing ACC_M1_W1 (one restricted!)
    c1 = client.post("/api/workspace/cases", json={
        "title": "Susheva UPI Mule Fraud #1",
        "priority": "CRITICAL",
        "complaint_ref": "NCRP-2026-0091",
        "reported_loss_amount": "100000.00",
        "origin_txn_id": "TXN_ORIG_W1",
        "subject_account_id": "ACC_M1_W1",
        "notes": "Victim reported instant UPI debit.",
    }, headers=inv_headers)
    assert c1.status_code == 200
    case_id_1 = c1.json()["case_id"]

    c2 = client.post("/api/workspace/cases", json={
        "title": "Restricted Senior Case #2",
        "priority": "HIGH",
        "subject_account_id": "ACC_M1_W1",
        "allowed_roles": ["ADMINISTRATOR"],
    }, headers=inv_headers)
    assert c2.status_code == 200
    case_id_2 = c2.json()["case_id"]

    # Module I: Cross-case intelligence respects case-level authorization!
    cc_admin = client.get("/api/intelligence/cross-case", params={"account_query": "ACC_M1_W1"}, headers=inv_headers)
    assert cc_admin.status_code == 200
    admin_case_ids = {c["case_id"] for r in cc_admin.json()["recurring_accounts"] for c in r["cases"]}
    assert case_id_1 in admin_case_ids and case_id_2 in admin_case_ids

    cc_limited = client.get(
        "/api/intelligence/cross-case",
        params={"account_query": "ACC_M1_W1"},
        headers={"X-User-Id": "Junior", "X-User-Role": "ANALYST", "X-Allowed-Cases": case_id_1},
    )
    assert cc_limited.status_code == 200
    limited_case_ids = {c["case_id"] for r in cc_limited.json()["recurring_accounts"] for c in r["cases"]}
    assert case_id_1 in limited_case_ids
    assert case_id_2 not in limited_case_ids  # Unauthorized case MUST NOT be exposed!
    assert cc_limited.json()["restricted_cases_excluded"] >= 1

    # Module O: Tasks & comments
    t_res = client.post(f"/api/workspace/cases/{case_id_1}/tasks", json={"title": "Send lien notice to Partner Bank"}, headers=inv_headers)
    assert t_res.status_code == 200
    t_upd = client.patch(f"/api/workspace/tasks/{t_res.json()['id']}", json={"status": "COMPLETED"}, headers=inv_headers)
    assert t_upd.status_code == 200 and t_upd.json()["status"] == "COMPLETED"

    cmt_res = client.post(f"/api/workspace/cases/{case_id_1}/comments", json={"body": "Confirmed UTR match.", "comment_type": "OBSERVATION"}, headers=inv_headers)
    assert cmt_res.status_code == 200

    # Module N: Fund Recovery Monitoring (traced != recovered, exact Decimal)
    bad_rec = client.post(f"/api/recovery/{case_id_1}", json={
        "reported_amount": "100000.00", "traced_amount": "80000.00", "recovered_amount": "120000.00",
    }, headers=inv_headers)
    assert bad_rec.status_code == 400  # Recovered cannot exceed reported

    rec = client.post(f"/api/recovery/{case_id_1}", json={
        "txn_id": "TXN_ORIG_W1",
        "account_id": "ACC_CON_W1",
        "institution_name": "Partner Bank",
        "reported_amount": "100000.00",
        "identified_amount": "100000.00",
        "traced_amount": "75000.00",
        "frozen_amount": "40000.00",
        "recovered_amount": "15000.00",
        "status": "PARTIALLY_RECOVERED",
    }, headers=inv_headers)
    assert rec.status_code == 200
    rec_data = rec.json()
    assert rec_data["traced_amount"] == "75000.00"
    assert rec_data["recovered_amount"] == "15000.00"
    assert rec_data["untraced_amount"] == "25000.00"

    # Module L: Digital Evidence Vault with SHA-256 verification
    ev_bytes = b"Bank statement excerpt for TXN_ORIG_W1 - Susheva Bank"
    ev_up = client.post(
        "/api/evidence/upload",
        files={"file": ("statement.txt", ev_bytes, "text/plain")},
        data={"case_id": case_id_1, "txn_id": "TXN_ORIG_W1", "description": "Account statement"},
        headers=inv_headers,
    )
    assert ev_up.status_code == 200
    ev_id = ev_up.json()["evidence_id"]
    assert len(ev_up.json()["sha256_hash"]) == 64

    ev_dl = client.get(f"/api/evidence/{ev_id}/download", headers=inv_headers)
    assert ev_dl.status_code == 200 and ev_dl.content == ev_bytes
    ev_hist = client.get(f"/api/evidence/{ev_id}/history", headers=inv_headers)
    assert ev_hist.status_code == 200 and len(ev_hist.json()["access_history"]) >= 2

    # Module J: Grounded Natural Language Investigation Assistant
    ask = client.post("/api/assistant/query", json={
        "case_id": case_id_1,
        "question": "Where did the original fraud money go and are there circular movements?",
    }, headers=inv_headers)
    assert ask.status_code == 200
    adata = ask.json()
    assert len(adata["tools_executed"]) >= 2
    assert "TXN_ORIG_W1" in adata["supporting_txn_ids"]
    assert len(adata["uncertainty_notes"]) >= 1

    # Module K & P: 15-Section Dossier & PDF/CSV/XLSX/JSON exports + FIU internal workflow
    wf = client.post(f"/api/reports/{case_id_1}/fiu-workflow", json={"status": "INTERNAL_REVIEW", "notes": "Ready for PO"}, headers=inv_headers)
    assert wf.status_code == 200
    assert wf.json()["fiu_workflow_status"] == "INTERNAL_REVIEW"

    dossier = client.get(f"/api/reports/{case_id_1}/dossier", headers=inv_headers)
    assert dossier.status_code == 200
    assert len(dossier.json()["sections"]) >= 15

    for fmt, prefix in (("pdf", b"%PDF"), ("csv", b"Section,Field"), ("xlsx", b"PK"), ("json", b"{")):
        exp = client.get(f"/api/reports/{case_id_1}/export", params={"format": fmt}, headers=inv_headers)
        assert exp.status_code == 200
        assert exp.content.startswith(prefix), f"Export format {fmt} did not start with expected signature"

    # Verify audit hash chain stayed 100% intact across all workspace/recovery/evidence/workflow writes!
    chain = client.get(f"/api/audit/verify/{case_id_1}")
    assert chain.status_code == 200
    assert chain.json()["valid"] is True
