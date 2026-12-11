# SentinelGraph AI — Repository & Architecture Audit (`PROJECT_AUDIT.md`)

**Audited workspace:** `/Users/karthikm/Desktop/sentinelgraph`  
**Audit scope:** Backend (FastAPI / SQLAlchemy / Alembic / LangGraph / NetworkX / scikit-learn), Frontend (React / TypeScript / Vite / Tailwind / Recharts), Database (SQLite / PostgreSQL), Security, and Test Suite.

---

## 1. Existing Capabilities (Reused & Preserved)

| Area | Existing Implementation | Status |
|---|---|---|
| **Core API** | FastAPI (`backend/app/main.py`) with CORS, security headers, 503 warm-up guard, Swagger `/docs`, and modular routers (`health`, `alerts`, `investigations`, `audit`, `evaluation`, `entities`). | Solid — preserve all routes & contracts. |
| **Database & Migrations** | SQLAlchemy 2.x + Alembic (`0001`, `0002`) supporting SQLite locally and PostgreSQL in Docker/production. Indexed on `(sender_account_id, timestamp)` and `(receiver_account_id, timestamp)`. | Solid — evolve via Alembic `0003`. |
| **Synthetic & External Data** | India-first INR generator (`data_generator.py`) with 8 typologies + legitimate look-alikes; Kaggle IBM AML CSV loader (`external_data.py`). | Reusable — extend with unified CSV/JSON/Excel ingestion & preview validation. |
| **Monitoring & Triage** | Dual engine (`monitor.py`): deterministic India rules (₹50,000 PAN threshold structuring, UPI mule chains, velocity, pass-through, fan-in/fan-out) + `IsolationForest`; risk-based triage (`triage.py`). | Reusable — extend with LOF, statistical & graph anomaly detectors with explainable findings. |
| **Multi-Agent Investigation** | 15-node LangGraph `StateGraph` (`workflow.py`) with deterministic fact sheet, filing policy (`FILE_STR` Tier 1–3 / `NO_FILE`), deterministic Fact Checker (HTTP 409 approval gate), and SHA-256 hash-chained audit trail (`auditing.py`). | Solid — preserve completely. |
| **Graph & Round-Trip** | NetworkX `DiGraph` in `graph_store.py` + time-ordered DFS round-trip detector in `round_trip.py`. | Reusable foundation — extend with Decimal multi-layer fund-flow reconstruction, attribution/uncertainty tracking, community/component discovery, and multi-cycle detection. |
| **Entity Explorer & UI** | React 18 + TypeScript + Susheva Bank pure B&W rounded neo-brutalist UI with `Cmd/Ctrl+K` quick search, Entity Explorer, Overview, Cases, Alerts, Audit Trail, Evaluation, and Demo Controls. | Reusable — expand cleanly with dedicated intelligence modules without breaking existing screens. |
| **Automated Tests** | 37 pytest tests covering API, security, audit chain, fact checker, filing policy, planner, risk scoring, external IBM loader, and E2E pipeline. | Baseline — all 37 must remain green while adding comprehensive new module tests. |

---

## 2. Identified Gaps, Limitations & Technical Debt

1. **No Unified Transaction Ingestion Pipeline (Module A)**: Only `external_data.py` (IBM CSV overwrite) and `data_generator.py` exist. No non-destructive CSV/JSON/Excel upload with column mapping, duplicate detection, row-level validation preview, or source dataset provenance.
2. **Floating-Point Financial Math**: `Transaction.amount` is stored as SQL `Float` and summed with Python `float`. Multi-layer fund flow tracing, conservation checks, and recovery tracking require exact `decimal.Decimal` arithmetic (quantized to `0.01`).
3. **No Multi-Layer Fund Flow Reconstruction (Module B)**: Current `graph_store.py` aggregates all edges between two accounts without time-ordered amount conservation, splitting/consolidation detection, attributed vs. untraced calculations, or explicit uncertainty modeling when an intermediary mixes funds.
4. **Limited Circular Flow & Hidden Network Analysis (Modules D & H)**: `round_trip.py` stops at the first cycle for one account; no multi-cycle catalog, duration/amount breakdown, community detection, common intermediary finder, or observed-vs-inferred relationship labeling.
5. **No Standalone Account Risk Engine or Multi-Model Anomaly Suite (Modules F & G)**: Risk scoring only runs inside an investigation case (`risk_scoring.py`) rather than dynamically across any account with transparent indicator weights, confidence/completeness scores, and non-protected features. Anomaly detection only uses `IsolationForest` without Local Outlier Factor (LOF), z-score statistical deviations, or graph degree/velocity anomalies.
6. **No Cross-Case Intelligence or Case-Level Authorization (Modules I, M, O)**: Cases cannot be manually created, assigned to investigators, prioritized, commented on, or tracked with follow-up tasks; there is no RBAC enforcement or cross-case shared-account intelligence respecting case-level access control.
7. **No Grounded Natural Language Assistant (Module J)**: Investigators cannot query real database records, fund flows, risk scores, cycles, or cross-case overlaps via validated analytical tools.
8. **No Digital Evidence Locker or Fund Recovery Tracker (Modules L & N)**: `EvidenceItem` only stores agent JSON snapshots; there is no file upload locker with SHA-256 file integrity hashes, access history, or distinct fund-recovery lifecycle tracking (Reported → Identified → Traced → Bank-Notified → Frozen/Lien-Marked → Recovered vs. Untraced).
9. **Limited Report Exports (Module K & P)**: Currently only Markdown STR drafts exist. Investigators need reproducible PDF, CSV, Excel (`.xlsx`), and JSON investigation packages covering all 15 forensic sections + configurable AML/FIU internal review workflow statuses.
10. **Security Hardening**: Only an optional `ADMIN_TOKEN` header exists; no role-based access control (`X-User-Role`, `X-User-Id`, `X-Allowed-Cases`), no API rate limiting, and no file upload size/type validation.

---

## 3. Architectural Principles for Enhancement

- **Zero Breaking Changes**: Keep all existing endpoints (`/api/alerts`, `/api/investigations`, `/api/audit`, `/api/evaluation`, `/api/entities`, `/api/health`) and all 37 existing tests intact.
- **Exact Financial Precision**: All fund-flow attribution, conservation, splitting/consolidation, and recovery calculations use `decimal.Decimal` with `ROUND_HALF_UP` to 2 decimal places (`₹0.01`).
- **Epistemic Honesty**: Never treat inferred attribution as proven ownership; never treat traced funds as recovered funds; never claim direct FIU-IND submission; never fabricate transactions in NL assistant answers.
- **Additive Schema Evolution**: Introduce new columns and tables via Alembic revision `0003` so both SQLite and PostgreSQL upgrade cleanly in place.
