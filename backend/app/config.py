import os
from pydantic_settings import BaseSettings, SettingsConfigDict
from typing import Optional


class Settings(BaseSettings):
    PROJECT_NAME: str = "SentinelGraph"
    VERSION: str = "1.0.0"
    API_PREFIX: str = "/api"
    
    # Environment
    ENVIRONMENT: str = "development"
    DEBUG: bool = True
    
    # ---------------------------------------------------------------- AI / LLM
    # LLM_PROVIDER: "groq" (default), "openai_compatible" (any OpenAI-compatible server, e.g. a custom
    # or fine-tuned model on Ollama / vLLM / LM Studio), or "mock" (no LLM; deterministic fallbacks).
    LLM_PROVIDER: str = "groq"
    LLM_API_KEY: Optional[str] = None          # Groq key (or your provider's key); GROQ_API_KEY also works
    LLM_MODEL: Optional[str] = None            # default on Groq: openai/gpt-oss-120b
    LLM_BASE_URL: Optional[str] = None         # e.g. http://localhost:11434/v1 for Ollama
    LLM_TIMEOUT_S: float = 45.0
    LLM_MAX_RETRIES: int = 2
    LLM_MAX_TOKENS: int = 2048
    LLM_TEMPERATURE: float = 0.1
    # Mask customer names, PAN, phones, e-mails and account IDs before data leaves the bank.
    # "auto" = mask for external APIs, not for a model on localhost / a private network.
    LLM_MASK_PII: str = "auto"
    # Groq's free plan counts limits PER MODEL (gpt-oss-120b and gpt-oss-20b: 30 requests/min,
    # 1,000 requests/day, 8,000 tokens/min, 200,000 tokens/day each). So heavy reasoning goes to the
    # main model and quick steps to a second "fast" model, and each falls over to the other.
    LLM_FAST_MODEL: Optional[str] = None       # default on Groq: openai/gpt-oss-20b ("same" = use LLM_MODEL only)
    LLM_TOKENS_PER_MINUTE: int = 8000          # per model; replaced by the provider's own headers once known
    LLM_DAILY_TOKENS_PER_MODEL: int = 190000   # stop just under the provider's daily token limit
    LLM_DAILY_TOKEN_BUDGET: int = 0            # optional overall cap across models (0 = none)
    LLM_INTERACTIVE_RESERVE: float = 0.15      # share of each model's daily requests kept for the investigator
    LLM_CONCURRENCY: int = 2                   # LLM calls in flight at once, across all investigations
    LLM_MAX_WAIT_BACKGROUND_S: float = 150.0   # background work waits for the AI rather than skipping it
    LLM_MAX_WAIT_INTERACTIVE_S: float = 20.0   # the investigator never waits longer than this
    LLM_COOLDOWN_S: int = 120                  # (legacy) longest pause after an HTTP 429
    # Legacy names (still honoured)
    GROQ_API_KEY: Optional[str] = None
    GROQ_MODEL: str = "openai/gpt-oss-120b"  # llama-3.3-70b-versatile was retired on 16 Aug 2026
    USE_MOCK_LLM: bool = False

    # ---------------------------------------------------------------- AI automation
    # Investigate every triaged alert automatically in the background (AI does the work; the
    # investigator only reviews). AUTO_INVESTIGATE_CONCURRENCY keeps within LLM rate limits.
    AUTO_INVESTIGATE: bool = True
    AUTO_INVESTIGATE_CONCURRENCY: int = 2
    AUTO_INVESTIGATE_BATCH: int = 12           # alerts picked up per sweep
    AUTO_INVESTIGATE_INTERVAL_S: int = 20
    # PMLA / FIU-IND: an STR is due within 7 working days of concluding that activity is suspicious.
    STR_DUE_WORKING_DAYS: int = 7
    
    # Database Configuration
    # Supports Postgres in Docker/Production and SQLite fallback for instant zero-dependency local runs
    DATABASE_URL: str = "sqlite:///./sentinelgraph.db"
    
    # Deterministic Risk Score Thresholds
    RISK_BAND_LOW_MAX: int = 30
    RISK_BAND_MEDIUM_MAX: int = 60
    RISK_BAND_HIGH_MAX: int = 80
    RISK_BAND_CRITICAL_MAX: int = 100
    
    # Decision Policy Thresholds (calibrated against synthetic dataset risk distribution)
    DECISION_ALLOW_MAX: int = 30
    DECISION_REVIEW_MAX: int = 70
    DECISION_BLOCK_MIN: int = 71
    
    # Seed demo data in a background thread on startup (the port opens immediately).
    SEED_IN_BACKGROUND: bool = True

    # Security
    # When set, destructive or expensive endpoints (replace the dataset, run an evaluation)
    # require the header `X-Admin-Token: <value>`. Leave unset only for local development.
    ADMIN_TOKEN: Optional[str] = None
    # Comma-separated list of browser origins allowed to call the API ("*" = any, no credentials).
    ALLOWED_ORIGINS: str = "*"

    # Investigation parameters
    MAX_INVESTIGATION_LOOPS: int = 2
    EVIDENCE_CONFIDENCE_THRESHOLD: float = 0.65

    # Platform Governance & Evidence Vault
    EVIDENCE_STORAGE_DIR: str = "./evidence_vault"
    MAX_UPLOAD_MB: int = 15
    RATE_LIMIT_PER_MINUTE: int = 600
    ENABLE_RATE_LIMIT: bool = True
    
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore"
    )
    
    # ---- resolved LLM settings
    @property
    def llm_provider(self) -> str:
        if self.USE_MOCK_LLM:
            return "mock"
        p = (self.LLM_PROVIDER or "groq").strip().lower()
        return p if p in ("groq", "openai_compatible", "mock") else "groq"

    @property
    def llm_api_key(self) -> Optional[str]:
        key = (self.LLM_API_KEY or self.GROQ_API_KEY or "").strip()
        if not key or key.startswith("gsk_placeholder") or key.lower() in ("changeme", "your-key-here"):
            return None
        return key

    @property
    def llm_model(self) -> str:
        if self.LLM_MODEL:
            return self.LLM_MODEL
        return self.GROQ_MODEL if self.llm_provider == "groq" else "llama3.1"

    @property
    def llm_fast_model(self) -> Optional[str]:
        v = (self.LLM_FAST_MODEL or "").strip()
        if v.lower() == "same":
            return None
        if v:
            return v
        if self.llm_provider == "groq" and self.llm_model.startswith("openai/gpt-oss-120b"):
            return "openai/gpt-oss-20b"
        return None

    @property
    def llm_base_url(self) -> str:
        if self.LLM_BASE_URL:
            return self.LLM_BASE_URL
        return "https://api.groq.com/openai/v1" if self.llm_provider == "groq" else ""

    @property
    def is_mock_llm(self) -> bool:
        p = self.llm_provider
        if p == "mock":
            return True
        if p == "openai_compatible":
            return not self.llm_base_url
        return self.llm_api_key is None


settings = Settings()
