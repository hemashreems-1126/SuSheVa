# SentinelGraph AI — Database Schema (`DATABASE_SCHEMA.md`)

Schema is managed via **Alembic** (`backend/alembic/versions/`) and supports **SQLite** (local/dev) and **PostgreSQL 16** (Docker/production) identically.

---

## 1. Existing Tables (Revisions `0001` & `0002`, Preserved)

- `customers`: Subject KYC profiles (`customer_id`, `full_name`, `email`, `risk_tier`, `kyc_status`, `occupation`, `country`, `is_pep`, `is_sanctioned`, `kyc_notes`).
- `accounts`: Bank/UPI accounts (`account_id`, `customer_id`, `account_type`, `balance`, `currency`, `opened_at`, `status`, `fraud_role` [eval-only]).
- `transactions`: Core financial ledger (`txn_id`, `sender_account_id`, `receiver_account_id`, `amount`, `currency`, `txn_type`, `channel`, `timestamp`, `is_fraud_injected`, `fraud_pattern_type`).
- `alerts`: Monitoring alerts (`alert_id`, `entity_type`, `entity_id`, `alert_type`, `severity`, `raw_score`, `priority_rank`, `status`, `trigger_reason`, `features_json`, `split_type`).
- `investigation_cases`: Multi-agent & manual cases (`case_id`, `alert_id` [nullable for manual cases in `0003`], `planner_mode`, `status`, `final_risk_score`, `final_risk_band`, `final_decision`, `sar_report_text`, `sar_narrative_json`, `agent_trail_json`, plus workspace metadata added in `0003`).
- `evidence_items`, `hypotheses`, `audit_logs` (with `prev_hash` SHA-256 chain), `investigator_feedback`, `evaluation_metrics`.

---

## 2. Schema Additions in Revision `0003` (`financial_intelligence_platform`)

### 2.1 Extended Columns on `transactions`
| Column | Type | Purpose |
|---|---|---|
| `payment_reference` | `String(128)` (indexed) | UTR / UPI ref / NEFT ref / complaint linkage |
| `source_institution` | `String(128)` | Originating bank / PSP name (default `"Susheva Bank"`) |
| `txn_status` | `String(32)` | `COMPLETED`, `PENDING`, `REVERSED`, `FROZEN` |
| `source_dataset` | `String(128)` (indexed) | Ingestion batch ID or `"SYNTHETIC_SEED"` |
| `evidence_ref` | `String(128)` | Optional link to uploaded source file / evidence ID |

### 2.2 Extended Columns on `investigation_cases`
| Column | Type | Purpose |
|---|---|---|
| `title` | `String(255)` | Human-readable case title |
| `priority` | `String(32)` | `CRITICAL`, `HIGH`, `MEDIUM`, `LOW` |
| `assigned_to` | `String(128)` (indexed) | Assigned investigator ID/name |
| `complaint_ref` | `String(128)` (indexed) | Cybercrime / NCRP / internal complaint reference |
| `reported_loss_amount` | `String(32)` | Exact decimal string of reported fraud loss |
| `origin_txn_id` | `String(64)` | Originating fraud transaction reference |
| `fiu_workflow_status` | `String(32)` | `NOT_STARTED`, `DRAFT`, `INTERNAL_REVIEW`, `PO_APPROVED`, `EXPORTED_FOR_FILING` |
| `allowed_roles_json` | `JSON` | Optional case-level access restriction list |

### 2.3 New Tables

1. **`ingestion_batches`** (Module A)
   - `batch_id` (unique), `source_name`, `file_format` (`CSV`/`JSON`/`XLSX`/`API`), `institution_name`, `uploaded_by`, `total_rows`, `imported_rows`, `duplicate_rows`, `invalid_rows`, `validation_errors_json`, `column_mapping_json`, `status`, `created_at`.
2. **`digital_evidence`** (Module L)
   - `evidence_id` (unique), `case_id` (FK, nullable), `account_id`, `txn_id`, `filename`, `content_type`, `file_size_bytes`, `sha256_hash` (indexed), `storage_path`, `description`, `tags_json`, `uploaded_by`, `created_at`.
3. **`evidence_access_logs`** (Module L)
   - `id`, `evidence_id` (FK), `actor`, `action` (`UPLOAD`, `VIEW_METADATA`, `DOWNLOAD`, `NOTE_ADDED`), `notes`, `timestamp`.
4. **`case_tasks`** (Modules M & O)
   - `id`, `case_id` (FK), `title`, `description`, `assigned_to`, `priority`, `status` (`OPEN`, `IN_PROGRESS`, `COMPLETED`, `BLOCKED`), `due_date`, `created_by`, `created_at`, `updated_at`.
5. **`case_comments`** (Modules M & O)
   - `id`, `case_id` (FK), `author`, `author_role`, `comment_type` (`NOTE`, `OBSERVATION`, `REVIEW`, `NOTIFICATION`), `body`, `linked_txn_id`, `linked_account_id`, `created_at`.
6. **`fund_recovery_records`** (Module N)
   - `id`, `recovery_id` (unique), `case_id` (FK), `txn_id`, `account_id`, `institution_name`, `reported_amount`, `identified_amount`, `traced_amount`, `notified_amount`, `bank_action_amount`, `frozen_amount`, `recovered_amount`, `untraced_amount` (all exact decimal strings `String(32)`), `status`, `bank_reference`, `notes`, `updated_by`, `created_at`, `updated_at`.
7. **`fund_recovery_events`** (Module N)
   - `id`, `recovery_id` (FK), `previous_status`, `new_status`, `amount_delta`, `actor`, `notes`, `timestamp`.
8. **`assistant_messages`** (Module J)
   - `id`, `case_id` (indexed), `session_id`, `actor`, `role` (`user`/`assistant`), `content`, `tools_used_json`, `citations_json`, `created_at`.
