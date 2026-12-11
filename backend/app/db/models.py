import datetime
from sqlalchemy import (
    Column,
    Integer,
    String,
    Float,
    Boolean,
    DateTime,
    Text,
    ForeignKey,
    Index,
    JSON
)
from sqlalchemy.orm import relationship
from app.db.session import Base


class Customer(Base):
    __tablename__ = "customers"

    id = Column(Integer, primary_key=True, index=True)
    customer_id = Column(String(64), unique=True, index=True, nullable=False)
    full_name = Column(String(255), nullable=False)
    email = Column(String(255), nullable=False)
    risk_tier = Column(String(32), default="MEDIUM")  # LOW, MEDIUM, HIGH
    kyc_status = Column(String(32), default="VERIFIED")  # VERIFIED, PENDING, REJECTED
    occupation = Column(String(128), default="Professional")
    country = Column(String(64), default="IN")
    is_pep = Column(Boolean, default=False)
    is_sanctioned = Column(Boolean, default=False)
    kyc_notes = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    accounts = relationship("Account", back_populates="customer")


class Account(Base):
    __tablename__ = "accounts"

    id = Column(Integer, primary_key=True, index=True)
    account_id = Column(String(64), unique=True, index=True, nullable=False)
    customer_id = Column(String(64), ForeignKey("customers.customer_id"), nullable=False)
    account_type = Column(String(32), default="CHECKING")  # SAVINGS, CHECKING, BUSINESS
    balance = Column(Float, default=10000.0)
    currency = Column(String(8), default="INR")
    opened_at = Column(DateTime, default=datetime.datetime.utcnow)
    status = Column(String(32), default="ACTIVE")  # ACTIVE, FROZEN, CLOSED
    # Ground truth for EVALUATION ONLY: role of an account the synthetic criminal network controls
    # (e.g. UPI_MULE, LAYERING_HOP). Never read by agents, rules or the LLM.
    fraud_role = Column(String(64), nullable=True, index=True)

    customer = relationship("Customer", back_populates="accounts")


class Transaction(Base):
    __tablename__ = "transactions"

    id = Column(Integer, primary_key=True, index=True)
    txn_id = Column(String(64), unique=True, index=True, nullable=False)
    sender_account_id = Column(String(64), ForeignKey("accounts.account_id"), nullable=False, index=True)
    receiver_account_id = Column(String(64), ForeignKey("accounts.account_id"), nullable=False, index=True)
    amount = Column(Float, nullable=False)
    currency = Column(String(8), default="INR")
    txn_type = Column(String(32), default="WIRE")  # WIRE, ACH, CASH_DEPOSIT, CARD, INTERNAL
    channel = Column(String(32), default="ONLINE")  # ONLINE, ATM, BRANCH, API
    timestamp = Column(DateTime, default=datetime.datetime.utcnow, index=True)
    payment_reference = Column(String(128), nullable=True, index=True)
    source_institution = Column(String(128), default="Susheva Bank", nullable=True)
    txn_status = Column(String(32), default="COMPLETED", nullable=True)
    source_dataset = Column(String(128), default="SYNTHETIC_SEED", nullable=True, index=True)
    evidence_ref = Column(String(128), nullable=True)
    is_fraud_injected = Column(Boolean, default=False, index=True)
    fraud_pattern_type = Column(String(64), default="NONE")  # evaluation-only label; never read by agents

    # Most investigation queries are "this account's transactions in a time window".
    __table_args__ = (
        Index("ix_transactions_sender_time", "sender_account_id", "timestamp"),
        Index("ix_transactions_receiver_time", "receiver_account_id", "timestamp"),
    )


class Alert(Base):
    __tablename__ = "alerts"

    id = Column(Integer, primary_key=True, index=True)
    alert_id = Column(String(64), unique=True, index=True, nullable=False)
    entity_type = Column(String(32), default="TRANSACTION")  # TRANSACTION, ACCOUNT, CUSTOMER
    entity_id = Column(String(64), nullable=False, index=True)
    alert_type = Column(String(64), nullable=False, index=True)  # STRUCTURING, LAYERING, SMURFING, MULE_ACCOUNT, VELOCITY_ABUSE, ISOLATION_FOREST
    severity = Column(String(32), default="MEDIUM")  # LOW, MEDIUM, HIGH, CRITICAL
    raw_score = Column(Float, default=50.0)
    priority_rank = Column(Integer, default=1, index=True)
    status = Column(String(32), default="PENDING", index=True)  # PENDING, TRIAGED, INVESTIGATING, CLOSED, ESCALATED
    trigger_reason = Column(Text, nullable=False)
    features_json = Column(JSON, nullable=True)
    split_type = Column(String(16), default="TRAIN", index=True)  # TRAIN, TEST
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    triaged_at = Column(DateTime, nullable=True)

    investigation = relationship("InvestigationCase", back_populates="alert", uselist=False)


class InvestigationCase(Base):
    __tablename__ = "investigation_cases"

    id = Column(Integer, primary_key=True, index=True)
    case_id = Column(String(64), unique=True, index=True, nullable=False)
    alert_id = Column(String(64), ForeignKey("alerts.alert_id"), nullable=True)
    title = Column(String(255), nullable=True)
    priority = Column(String(32), default="MEDIUM", nullable=True)
    assigned_to = Column(String(128), nullable=True, index=True)
    complaint_ref = Column(String(128), nullable=True, index=True)
    reported_loss_amount = Column(String(32), nullable=True)
    origin_txn_id = Column(String(64), nullable=True)
    fiu_workflow_status = Column(String(32), default="DRAFT", nullable=True)
    allowed_roles_json = Column(JSON, nullable=True)
    planner_mode = Column(String(32), default="static")  # static, adaptive
    status = Column(String(32), default="IN_PROGRESS", index=True)  # IN_PROGRESS, COMPLETED, FAILED
    iterations_count = Column(Integer, default=1)
    
    # Deterministic Risk Assignment Outputs
    final_risk_score = Column(Float, default=0.0)
    final_risk_band = Column(String(32), default="LOW")  # LOW, MEDIUM, HIGH, CRITICAL
    final_decision = Column(String(32), default="ALLOW")  # ALLOW, REVIEW, BLOCK
    decision_rationale = Column(Text, nullable=True)
    
    # Multi-Agent Outputs
    plan_json = Column(JSON, nullable=True)
    hypotheses_json = Column(JSON, nullable=True)
    subagent_evidence_json = Column(JSON, nullable=True)
    reasoning_json = Column(JSON, nullable=True)
    sar_report_text = Column(Text, nullable=True)
    sar_narrative_json = Column(JSON, nullable=True)
    agent_trail_json = Column(JSON, nullable=True)  # chronological list of all agent steps

    # Indexed copies of the filing decision / tier (the source of truth stays in sar_narrative_json),
    # so the review inbox can filter and sort by urgency in SQL.
    filing_decision_code = Column(String(16), nullable=True, index=True)
    filing_tier_code = Column(String(32), nullable=True, index=True)

    @property
    def filing_decision(self):
        """FILE_STR / NO_FILE from the fact-checked report (None for cases from older versions)."""
        return ((self.sar_narrative_json or {}).get("filing_decision") or {}).get("decision")

    @property
    def filing_tier(self):
        return ((self.sar_narrative_json or {}).get("filing_decision") or {}).get("tier")

    @property
    def report_status(self):
        return ((self.sar_narrative_json or {}).get("verification") or {}).get("approval_status")

    @property
    def subject_name(self):
        return (self.sar_narrative_json or {}).get("subject_name")

    @property
    def headline(self):
        """One plain-English line saying why: the first ground of suspicion, or the reason not to file."""
        report = self.sar_narrative_json or {}
        grounds = report.get("grounds_of_suspicion") or []
        if grounds:
            return grounds[0].get("description")
        reasons = (report.get("filing_decision") or {}).get("reasons") or []
        return reasons[0] if reasons else None

    @property
    def analyst_review(self):
        """The latest analyst action on this case (AGREE / DISAGREE / OVERRIDE ...), or None if unreviewed."""
        if not self.feedback:
            return None
        return max(self.feedback, key=lambda f: f.id).feedback_type
    
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    completed_at = Column(DateTime, nullable=True)

    alert = relationship("Alert", back_populates="investigation")
    evidence_items = relationship("EvidenceItem", back_populates="case", cascade="all, delete-orphan")
    hypotheses = relationship("Hypothesis", back_populates="case", cascade="all, delete-orphan")
    audit_logs = relationship("AuditLog", back_populates="case", cascade="all, delete-orphan")
    feedback = relationship("InvestigatorFeedback", back_populates="case", cascade="all, delete-orphan")

    # ---- AI-first review helpers (computed, not stored)
    @property
    def file_by(self):
        """STR due date (7 working days after the AI concluded), only for recommended filings."""
        if self.filing_decision != "FILE_STR":
            return None
        from app.services.automation import file_by_date
        return file_by_date(self.completed_at)

    @property
    def ai_briefing(self):
        return (self.sar_narrative_json or {}).get("ai_briefing")

    @property
    def reviewed(self) -> bool:
        return bool(self.feedback)


class EvidenceItem(Base):
    __tablename__ = "evidence_items"

    id = Column(Integer, primary_key=True, index=True)
    case_id = Column(String(64), ForeignKey("investigation_cases.case_id"), nullable=False)
    agent_name = Column(String(64), nullable=False)
    evidence_type = Column(String(64), nullable=False)  # TRANSACTION_HISTORY, GRAPH_TOPOLOGY, BEHAVIOR_STATS, KYC_DOCUMENTS, EXTERNAL_INTELLIGENCE
    data_json = Column(JSON, nullable=False)
    confidence_score = Column(Float, default=1.0)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    case = relationship("InvestigationCase", back_populates="evidence_items")


class Hypothesis(Base):
    __tablename__ = "hypotheses"

    id = Column(Integer, primary_key=True, index=True)
    case_id = Column(String(64), ForeignKey("investigation_cases.case_id"), nullable=False)
    hypothesis_id = Column(String(32), nullable=False)
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=False)
    probability = Column(Float, default=0.5)
    status = Column(String(32), default="INCONCLUSIVE")  # SUPPORTED, REFUTED, INCONCLUSIVE
    corroborating_evidence = Column(JSON, nullable=True)
    contradicting_evidence = Column(JSON, nullable=True)

    case = relationship("InvestigationCase", back_populates="hypotheses")


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    case_id = Column(String(64), ForeignKey("investigation_cases.case_id"), nullable=True, index=True)
    alert_id = Column(String(64), nullable=True, index=True)
    actor = Column(String(64), nullable=False, index=True)  # Supervisor, EvidenceRetrievalAgent, RiskAssignmentAgent, etc.
    action_type = Column(String(64), nullable=False, index=True)  # PLAN_GENERATED, EVIDENCE_COLLECTED, RISK_CALCULATED, etc.
    description = Column(Text, nullable=False)
    input_payload = Column(JSON, nullable=True)
    output_payload = Column(JSON, nullable=True)
    execution_time_ms = Column(Float, default=0.0)
    verification_hash = Column(String(64), nullable=False)  # SHA-256 digest of this entry + previous hash
    prev_hash = Column(String(64), nullable=True)  # hash of the previous entry in the case's chain
    timestamp = Column(DateTime, default=datetime.datetime.utcnow, index=True)

    case = relationship("InvestigationCase", back_populates="audit_logs")


class InvestigatorFeedback(Base):
    __tablename__ = "investigator_feedback"

    id = Column(Integer, primary_key=True, index=True)
    case_id = Column(String(64), ForeignKey("investigation_cases.case_id"), nullable=False)
    investigator_id = Column(String(64), default="analyst_default")
    feedback_type = Column(String(32), nullable=False)  # AGREE, DISAGREE, OVERRIDE, FALSE_POSITIVE, POLICY_ADJUSTMENT
    notes = Column(Text, nullable=False)
    adjusted_decision = Column(String(32), nullable=True)  # ALLOW, REVIEW, BLOCK
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    case = relationship("InvestigationCase", back_populates="feedback")


class EvaluationMetricRecord(Base):
    __tablename__ = "evaluation_metrics"

    id = Column(Integer, primary_key=True, index=True)
    run_id = Column(String(64), unique=True, index=True, nullable=False)
    timestamp = Column(DateTime, default=datetime.datetime.utcnow)
    split_type = Column(String(16), default="TEST")
    total_samples = Column(Integer, nullable=False)
    true_positives = Column(Integer, default=0)
    false_positives = Column(Integer, default=0)
    true_negatives = Column(Integer, default=0)
    false_negatives = Column(Integer, default=0)
    precision_score = Column(Float, nullable=False)
    recall_score = Column(Float, nullable=False)
    f1_score = Column(Float, nullable=False)
    accuracy_score = Column(Float, nullable=False)
    roc_auc = Column(Float, nullable=False)
    confusion_matrix_json = Column(JSON, nullable=False)
    classification_report_json = Column(JSON, nullable=False)
    # Full staged evaluation (detection, filing decision, fact-check robustness, per-typology)
    metrics_json = Column(JSON, nullable=True)
    dataset_name = Column(String(128), default="synthetic-india-v2")


class IngestionBatch(Base):
    __tablename__ = "ingestion_batches"

    id = Column(Integer, primary_key=True, index=True)
    batch_id = Column(String(64), unique=True, index=True, nullable=False)
    source_name = Column(String(255), nullable=False)
    file_format = Column(String(32), nullable=False)  # CSV, JSON, XLSX, API
    institution_name = Column(String(128), default="Susheva Bank")
    uploaded_by = Column(String(128), default="analyst")
    total_rows = Column(Integer, default=0)
    imported_rows = Column(Integer, default=0)
    duplicate_rows = Column(Integer, default=0)
    invalid_rows = Column(Integer, default=0)
    validation_errors_json = Column(JSON, nullable=True)
    column_mapping_json = Column(JSON, nullable=True)
    status = Column(String(32), default="COMPLETED")
    created_at = Column(DateTime, default=datetime.datetime.utcnow)


class DigitalEvidence(Base):
    __tablename__ = "digital_evidence"

    id = Column(Integer, primary_key=True, index=True)
    evidence_id = Column(String(64), unique=True, index=True, nullable=False)
    case_id = Column(String(64), ForeignKey("investigation_cases.case_id"), nullable=True, index=True)
    account_id = Column(String(64), nullable=True, index=True)
    txn_id = Column(String(64), nullable=True, index=True)
    filename = Column(String(255), nullable=False)
    content_type = Column(String(128), default="application/octet-stream")
    file_size_bytes = Column(Integer, default=0)
    sha256_hash = Column(String(64), nullable=False, index=True)
    storage_path = Column(String(512), nullable=False)
    description = Column(Text, nullable=True)
    tags_json = Column(JSON, nullable=True)
    # Fields the AI read from the document (labelled "from customer document", never "verified").
    ai_extraction_json = Column(JSON, nullable=True)
    uploaded_by = Column(String(128), default="analyst")
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    access_logs = relationship("EvidenceAccessLog", back_populates="evidence", cascade="all, delete-orphan")


class EvidenceAccessLog(Base):
    __tablename__ = "evidence_access_logs"

    id = Column(Integer, primary_key=True, index=True)
    evidence_id = Column(String(64), ForeignKey("digital_evidence.evidence_id"), nullable=False, index=True)
    actor = Column(String(128), nullable=False)
    action = Column(String(32), nullable=False)  # UPLOAD, VIEW_METADATA, DOWNLOAD, NOTE_ADDED
    notes = Column(Text, nullable=True)
    timestamp = Column(DateTime, default=datetime.datetime.utcnow)

    evidence = relationship("DigitalEvidence", back_populates="access_logs")


class CaseTask(Base):
    __tablename__ = "case_tasks"

    id = Column(Integer, primary_key=True, index=True)
    case_id = Column(String(64), ForeignKey("investigation_cases.case_id"), nullable=False, index=True)
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    assigned_to = Column(String(128), nullable=True)
    priority = Column(String(32), default="MEDIUM")
    status = Column(String(32), default="OPEN")  # OPEN, IN_PROGRESS, COMPLETED, BLOCKED
    due_date = Column(String(32), nullable=True)
    created_by = Column(String(128), default="analyst")
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow)


class CaseComment(Base):
    __tablename__ = "case_comments"

    id = Column(Integer, primary_key=True, index=True)
    case_id = Column(String(64), ForeignKey("investigation_cases.case_id"), nullable=False, index=True)
    author = Column(String(128), nullable=False)
    author_role = Column(String(64), default="INVESTIGATOR")
    comment_type = Column(String(32), default="NOTE")  # NOTE, OBSERVATION, REVIEW, NOTIFICATION
    body = Column(Text, nullable=False)
    linked_txn_id = Column(String(64), nullable=True)
    linked_account_id = Column(String(64), nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)


class FundRecoveryRecord(Base):
    __tablename__ = "fund_recovery_records"

    id = Column(Integer, primary_key=True, index=True)
    recovery_id = Column(String(64), unique=True, index=True, nullable=False)
    case_id = Column(String(64), ForeignKey("investigation_cases.case_id"), nullable=False, index=True)
    txn_id = Column(String(64), nullable=True, index=True)
    account_id = Column(String(64), nullable=True, index=True)
    institution_name = Column(String(128), default="Susheva Bank")
    # Stored as exact decimal strings ("0.00") to avoid IEEE-754 floating-point drift.
    reported_amount = Column(String(32), default="0.00")
    identified_amount = Column(String(32), default="0.00")
    traced_amount = Column(String(32), default="0.00")
    notified_amount = Column(String(32), default="0.00")
    bank_action_amount = Column(String(32), default="0.00")
    frozen_amount = Column(String(32), default="0.00")
    recovered_amount = Column(String(32), default="0.00")
    untraced_amount = Column(String(32), default="0.00")
    status = Column(String(32), default="REPORTED")
    bank_reference = Column(String(128), nullable=True)
    notes = Column(Text, nullable=True)
    updated_by = Column(String(128), default="analyst")
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow)

    events = relationship("FundRecoveryEvent", back_populates="record", cascade="all, delete-orphan")


class FundRecoveryEvent(Base):
    __tablename__ = "fund_recovery_events"

    id = Column(Integer, primary_key=True, index=True)
    recovery_id = Column(String(64), ForeignKey("fund_recovery_records.recovery_id"), nullable=False, index=True)
    previous_status = Column(String(32), nullable=True)
    new_status = Column(String(32), nullable=False)
    amount_delta = Column(String(32), default="0.00")
    actor = Column(String(128), default="analyst")
    notes = Column(Text, nullable=True)
    timestamp = Column(DateTime, default=datetime.datetime.utcnow)

    record = relationship("FundRecoveryRecord", back_populates="events")


class AssistantMessage(Base):
    __tablename__ = "assistant_messages"

    id = Column(Integer, primary_key=True, index=True)
    case_id = Column(String(64), nullable=True, index=True)
    session_id = Column(String(64), nullable=False, index=True)
    actor = Column(String(128), default="analyst")
    role = Column(String(16), nullable=False)  # user, assistant
    content = Column(Text, nullable=False)
    tools_used_json = Column(JSON, nullable=True)
    citations_json = Column(JSON, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
