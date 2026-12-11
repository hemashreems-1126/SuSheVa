"""
Module G: Multi-Model AI Anomaly Detection Engine.

Combines four complementary techniques over real ledger records:
  1. Isolation Forest (unsupervised tree ensemble)
  2. Local Outlier Factor (density-based local neighborhood outlier)
  3. Statistical Z-Score Deviation (per-account & global log-amount / burst outliers)
  4. Graph Connectivity Anomaly (abnormal fan-in / fan-out / pass-through topology)

Produces human-readable explanations for every detected anomaly without fabricating
unsupported accuracy metrics.
"""
from collections import defaultdict
from typing import Any, Dict, List

import numpy as np
from sklearn.ensemble import IsolationForest
from sklearn.neighbors import LocalOutlierFactor
from sqlalchemy.orm import Session

from app.db.models import Transaction
from app.services.money import ZERO, fmt_money, to_decimal


def run_multi_model_anomaly_scan(
    db: Session,
    contamination: float = 0.04,
    z_threshold: float = 2.8,
    limit: int = 40,
) -> Dict[str, Any]:
    contamination = max(0.01, min(float(contamination), 0.20))
    z_threshold = max(1.5, min(float(z_threshold), 6.0))

    txns = db.query(Transaction).order_by(Transaction.timestamp.asc()).limit(6000).all()
    if len(txns) < 10:
        return {
            "transactions_analyzed": len(txns),
            "accounts_analyzed": 0,
            "parameters": {"contamination": contamination, "z_threshold": z_threshold},
            "summary_by_technique": {},
            "anomalies": [],
            "evaluation_note": "Insufficient transaction rows (<10) for statistical/ML anomaly detection.",
        }

    # Build per-account behavioral feature matrix
    in_by_acc: Dict[str, List[Transaction]] = defaultdict(list)
    out_by_acc: Dict[str, List[Transaction]] = defaultdict(list)
    for t in txns:
        out_by_acc[t.sender_account_id].append(t)
        in_by_acc[t.receiver_account_id].append(t)

    accounts = sorted(set(in_by_acc.keys()) | set(out_by_acc.keys()))
    feature_rows = []
    acc_stats: Dict[str, Dict[str, Any]] = {}

    for acc in accounts:
        ins = in_by_acc.get(acc, [])
        outs = out_by_acc.get(acc, [])
        in_vol = float(sum((to_decimal(t.amount) for t in ins), ZERO))
        out_vol = float(sum((to_decimal(t.amount) for t in outs), ZERO))
        in_deg = len({t.sender_account_id for t in ins if t.sender_account_id != acc})
        out_deg = len({t.receiver_account_id for t in outs if t.receiver_account_id != acc})
        tx_count = len(ins) + len(outs)
        pass_ratio = (out_vol / in_vol) if in_vol > 0 else 0.0
        max_amt = max([float(to_decimal(t.amount)) for t in ins + outs] or [0.0])

        feature_rows.append([
            np.log1p(in_vol + out_vol),
            float(tx_count),
            float(in_deg),
            float(out_deg),
            min(pass_ratio, 5.0),
            np.log1p(max_amt),
        ])
        acc_stats[acc] = {
            "in_vol": in_vol,
            "out_vol": out_vol,
            "in_deg": in_deg,
            "out_deg": out_deg,
            "tx_count": tx_count,
            "pass_ratio": pass_ratio,
            "sample_txns": [t.txn_id for t in sorted(ins + outs, key=lambda x: x.amount, reverse=True)[:4]],
        }

    X = np.array(feature_rows, dtype=float)
    # Standardize features safely
    means = X.mean(axis=0)
    stds = np.where(X.std(axis=0) > 1e-6, X.std(axis=0), 1.0)
    X_scaled = (X - means) / stds

    anomalies: List[Dict[str, Any]] = []
    counts = {"ISOLATION_FOREST": 0, "LOCAL_OUTLIER_FACTOR": 0, "STATISTICAL_ZSCORE": 0, "GRAPH_TOPOLOGY": 0}

    # 1. Isolation Forest
    iso = IsolationForest(contamination=contamination, random_state=42, n_estimators=100)
    iso_preds = iso.fit_predict(X_scaled)
    iso_scores = -iso.decision_function(X_scaled)

    # 2. Local Outlier Factor
    n_neighbors = min(20, max(5, len(accounts) - 1))
    lof = LocalOutlierFactor(n_neighbors=n_neighbors, contamination=contamination)
    lof_preds = lof.fit_predict(X_scaled)
    lof_scores = -lof.negative_outlier_factor_

    for idx, acc in enumerate(accounts):
        st = acc_stats[acc]
        z_vol = float(X_scaled[idx, 0])
        z_freq = float(X_scaled[idx, 1])
        z_in = float(X_scaled[idx, 2])
        z_out = float(X_scaled[idx, 3])

        techniques: List[str] = []
        reasons: List[str] = []

        if iso_preds[idx] == -1:
            techniques.append("ISOLATION_FOREST")
            counts["ISOLATION_FOREST"] += 1
            reasons.append(f"Isolation Forest flagged global behavioral outlier (score {iso_scores[idx]:.2f}).")

        if lof_preds[idx] == -1:
            techniques.append("LOCAL_OUTLIER_FACTOR")
            counts["LOCAL_OUTLIER_FACTOR"] += 1
            reasons.append(f"Local Outlier Factor detected low-density neighborhood deviation (LOF {lof_scores[idx]:.2f}).")

        if z_vol >= z_threshold or z_freq >= z_threshold:
            techniques.append("STATISTICAL_ZSCORE")
            counts["STATISTICAL_ZSCORE"] += 1
            reasons.append(
                f"Statistical deviation: volume z={z_vol:.2f}, frequency z={z_freq:.2f} (threshold {z_threshold})."
            )

        if (st["in_deg"] >= 5 and st["pass_ratio"] >= 0.75) or z_in >= z_threshold or z_out >= z_threshold:
            techniques.append("GRAPH_TOPOLOGY")
            counts["GRAPH_TOPOLOGY"] += 1
            reasons.append(
                f"Abnormal graph connectivity: {st['in_deg']} inbound / {st['out_deg']} outbound counterparties, pass-through ratio {st['pass_ratio']:.2f}."
            )

        if techniques:
            # Composite anomaly priority (consensus across models)
            severity = "CRITICAL" if len(techniques) >= 3 else ("HIGH" if len(techniques) == 2 else "MEDIUM")
            anomalies.append({
                "account_id": acc,
                "severity": severity,
                "consensus_count": len(techniques),
                "techniques": techniques,
                "isolation_forest_score": round(float(iso_scores[idx]), 3),
                "lof_score": round(float(lof_scores[idx]), 3),
                "volume_z_score": round(z_vol, 2),
                "frequency_z_score": round(z_freq, 2),
                "total_volume": fmt_money(to_decimal(st["in_vol"] + st["out_vol"])),
                "tx_count": st["tx_count"],
                "in_degree": st["in_deg"],
                "out_degree": st["out_deg"],
                "explanation": " ".join(reasons),
                "supporting_txn_ids": st["sample_txns"],
            })

    anomalies.sort(key=lambda a: (a["consensus_count"], a["isolation_forest_score"]), reverse=True)

    return {
        "transactions_analyzed": len(txns),
        "accounts_analyzed": len(accounts),
        "parameters": {"contamination": contamination, "z_threshold": z_threshold},
        "total_anomalies": len(anomalies),
        "summary_by_technique": counts,
        "anomalies": anomalies[:limit],
        "evaluation_note": (
            "Unsupervised anomaly detections highlight statistical/structural outliers for triage. "
            "Use the Evaluation module (/evaluation) for labeled precision/recall benchmarks on held-out data."
        ),
    }
