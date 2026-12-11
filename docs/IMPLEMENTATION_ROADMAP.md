# SentinelGraph AI — Implementation Roadmap (`IMPLEMENTATION_ROADMAP.md`)

All 16 platform modules (A–P) are integrated into the existing FastAPI + SQLAlchemy + React codebase across four incremental, tested phases.

---

## Phase 1: Foundation, Ingestion, Fund Flow Reconstruction & Timeline
- [x] Complete repository audit & author 5 core architecture documents (`PROJECT_AUDIT.md`, `IMPLEMENTATION_ROADMAP.md`, `SYSTEM_ARCHITECTURE.md`, `DATABASE_SCHEMA.md`, `API_SPECIFICATION.md`).
- [x] **Schema & Security Foundation**: Added Alembic migration `0003_financial_intelligence_platform.py`, extended transaction & case workspace columns, 8 new tables, RBAC (`ADMINISTRATOR`, `SENIOR_INVESTIGATOR`, `INVESTIGATOR`, `ANALYST`, `READ_ONLY_REVIEWER`), case-level access control (`X-Allowed-Cases`), and API rate limiting (`RateLimitMiddleware`).
- [x] **Module A — Transaction Ingestion**: CSV, JSON, and Excel (`.xlsx`) upload + schema auto-mapping, validation preview before commit, duplicate detection, timestamp/currency normalization, ingestion batch summaries, and `BankConnectorInterface` + synthetic Susheva Bank demo connector.
- [x] **Module B — Multi-Layer Fund Flow Reconstruction**: Exact `Decimal` BFS/DFS chronological path tracer, splitting & consolidation detection, strict conservation & proportional/FIFO attribution without double-counting, traced vs. untraced calculation, max-flow & centrality metrics, and explicit uncertainty indicators.
- [x] **Module C — Interactive Transaction Graph**: Filterable multi-hop graph endpoint (`/api/intelligence/graph`) & pure B&W SVG visualizer with hover flow inspector and JSON snapshot export.
- [x] **Module E — Transaction Timeline Reconstruction**: Chronological timeline combining originating transfers, downstream hops, splits, consolidations, recovery milestones, and investigator observations.

## Phase 2: Circular Flows, Explainable Risk, Multi-Model Anomalies & Cross-Case Intelligence
- [x] **Module D — Circular Transaction Detection**: Time-ordered multi-cycle DFS detector returning all cycles, involved accounts/transactions, exact `Decimal` volume, duration, and neutral caution notes.
- [x] **Module F — Dynamic Account Risk Scoring**: Explainable 0–100 behavioral risk engine across 6 non-protected indicators with configurable weights, supporting transaction IDs, confidence & completeness scores.
- [x] **Module G — AI Anomaly Detection**: Multi-technique detector combining Isolation Forest, Local Outlier Factor (LOF), statistical z-score deviations, and graph connectivity anomalies with per-anomaly explanations.
- [x] **Module H — Hidden Network Discovery**: Connected components, greedy modularity communities, common intermediary bridges, and high-centrality hubs explicitly classified as `DIRECTLY_OBSERVED`, `ALGORITHMICALLY_INFERRED`, or `REQUIRES_VERIFICATION`.
- [x] **Module I — Cross-Case Account Intelligence**: Search recurring accounts, overlapping networks, and shared payment references strictly scoped to authorized cases.

## Phase 3: Grounded AI Assistant, Reports, Evidence Vault, Case Workspace & Fund Recovery
- [x] **Module J — Natural Language Investigation Assistant**: Tool-backed assistant grounded exclusively in validated SQL/graph tools with supporting transaction IDs, uncertainty disclosures, and persisted case-scoped conversation history.
- [x] **Module K — Automated Investigation Reports**: Reproducible 15-section forensic investigation dossier exportable as **PDF**, **CSV**, **Excel (`.xlsx`)**, and **JSON**.
- [x] **Module L — Digital Evidence Management**: Content-addressed immutable file vault with SHA-256 cryptographic hashing, download integrity verification, case/account/txn linkage, and access audit logs.
- [x] **Module M — Investigation Case Management**: Manual/complaint-linked case creation, assignment, priority/status updates, follow-up tasks, and RBAC enforcement.
- [x] **Module N — Fund Recovery Monitoring**: Exact `Decimal` recovery ledger tracking distinct statuses (*Reported*, *Identified*, *Traced*, *Notified*, *Bank Action*, *Frozen/Lien-Marked*, *Recovered*, *Untraced*) with immutable event transitions and pipeline charts.

## Phase 4: Collaboration, AML/FIU Workflow Support, Hardening & Verification
- [x] **Module O — Collaborative Workspace**: Case follow-up tasks, internal comments/observations, and unified activity feed integrated into Case Detail with hash-chained audit logging.
- [x] **Module P — AML & FIU-Related Workflow Support**: Configurable internal review status progression (`NOT_STARTED` → `DRAFT` → `INTERNAL_REVIEW` → `PO_APPROVED` → `EXPORTED_FOR_FILING`) with explicit non-official-FIU disclaimer.
- [x] **Frontend Navigation & UX**: Full Susheva Bank pure B&W rounded neo-brutalist UI covering all operational workspaces with zero dead buttons.
- [x] **Verification**: 41 backend pytest tests passing + TypeScript/Vite production build verified clean.
