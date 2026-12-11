# SentinelGraph AI — System Architecture (`SYSTEM_ARCHITECTURE.md`)

## 1. High-Level Layered Architecture

```mermaid
flowchart TB
    subgraph UI["Frontend — React 18 + TypeScript + Vite (Susheva Bank Workbench)"]
        Nav["12 Operational Workspaces (Overview · Cases · Transactions · Fund Flow · Network · Risk & Anomalies · Cross-Case · Assistant · Evidence · Recovery · Reports · Admin)"]
        GraphUI["Interactive Multi-Hop Transaction Graph & Timeline"]
        AuthUI["Session Role & Officer Identity Layer"]
    end

    subgraph Security["API Gateway & Governance Middleware (FastAPI)"]
        Headers["Security Headers · CORS · Rate Limiter"]
        RBAC["Role-Based Access Control & Case-Level Authorization"]
        Audit["SHA-256 Hash-Chained Audit Trail"]
    end

    subgraph Engine["Financial Intelligence Engine (Pure Python — Frontend-Independent)"]
        Ingest["Module A: Ingestion & Schema Normalizer (CSV / JSON / XLSX / Connector)"]
        Flow["Module B: Decimal Fund-Flow Reconstruction & Conservation Engine"]
        Cycles["Module D & H: Multi-Cycle & Hidden Network Discovery (NetworkX)"]
        RiskML["Module F & G: Explainable Account Risk & Multi-Model Anomaly Suite (IF / LOF / Z-Score / Graph)"]
        CrossCase["Module I: Authorized Cross-Case Account Intelligence"]
        Agents["Existing LangGraph 15-Node Investigation + Fact Checker"]
        Assistant["Module J: Grounded Tool-Backed NL Assistant (Optional Groq Rewording)"]
        Reports["Module K & P: Reproducible Report Exporter (PDF / CSV / XLSX / JSON) & AML Workflow"]
        Ops["Module L, M, N, O: Evidence Vault (SHA-256), Case Tasks/Comments, Fund Recovery Ledger"]
    end

    subgraph Storage["Persistence Layer"]
        DB[("SQLAlchemy ORM + Alembic (SQLite / PostgreSQL 16)")]
        Vault[("Immutable Evidence File Store (SHA-256 Content-Addressed)")]
    end

    UI --> Security --> Engine
    Engine --> DB
    Ops --> Vault
```

## 2. Core Engineering Decisions

### 2.1 Frontend-Independent Intelligence Engine
All financial algorithms (`fund_flow.py`, `ingestion.py`, `risk_engine.py`, `anomaly_engine.py`, `network_discovery.py`, `cross_case.py`, `assistant.py`, `report_exporter.py`, `recovery.py`, `evidence_vault.py`) live under `backend/app/services/` as pure Python services accepting a SQLAlchemy `Session` and returning typed dicts/Pydantic schemas. They can be invoked by FastAPI, CLI scripts, or unit tests independently.

### 2.2 Exact Decimal Financial Arithmetic
Every monetary calculation in fund-flow attribution, conservation tracking, splitting/consolidation detection, cycle totals, and fund recovery monitoring uses `decimal.Decimal` quantized to `Decimal("0.01")` (`ROUND_HALF_UP`).
- **Allocation & Uncertainty**: When an intermediary account receives victim-linked funds `I` and has concurrent other credits `B` before making outgoing transfers `O_1, ..., O_k`, the engine enforces conservation:
  - Total attributed outbound flow never exceeds `min(I, sum(O_j))`.
  - If `B > 0` (commingled funds) or multiple outgoing transfers exceed `I`, attribution is explicitly marked `PROPORTIONAL_COMMINGLED` or `FIFO_UNCERTAIN` with `is_uncertain = True` and an explicit explanation string.
  - Converging paths track visited transaction allocations by `txn_id` so the same transfer is never double-counted in total traced volume.

### 2.3 Role-Based Access Control & Case-Level Authorization
- Supported roles: `ADMINISTRATOR`, `SENIOR_INVESTIGATOR`, `INVESTIGATOR`, `ANALYST`, `READ_ONLY_REVIEWER`.
- Request headers (`X-User-Id`, `X-User-Role`, `X-Allowed-Cases`, plus existing `X-Admin-Token`) establish caller identity and permissions while remaining backward-compatible with existing tests and local development defaults.
- Cross-case intelligence strictly filters results to the caller's authorized case scope and returns a redacted count of restricted matches only when policy permits, never leaking unauthorized case details.

### 2.4 Grounded Natural Language Assistant
- Routes investigator questions to deterministic SQL and graph analytical tools (e.g., `trace_origin`, `top_receivers`, `cross_case_accounts`, `intermediary_summary`, `amount_search`, `cycle_scan`, `case_summary`, `account_risk_explain`).
- Every response includes `supporting_txn_ids`, `supporting_accounts`, `tools_executed`, and explicit `uncertainty_notes`.
- Optional Groq LLM may only format narrative prose around verified tool output; it cannot execute arbitrary SQL or fabricate records.

### 2.5 Future Extension Seams (Modular Interfaces)
- `BankConnectorInterface` in `ingestion.py` defines an explicit contract for authorized banking/UPI API integrations alongside a clearly marked synthetic demo connector.
- Currency normalization table supports multi-currency ingestion (INR base with explicit FX metadata preserved).
- Evidence storage abstracts path resolution so local content-addressed storage can be swapped for encrypted S3/GCS object storage without changing API contracts.
