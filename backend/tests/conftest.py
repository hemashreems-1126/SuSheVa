"""Test defaults: no background worker and no real LLM (tests that need an LLM use a fake server)."""
import os

os.environ.setdefault("AUTO_INVESTIGATE", "false")
os.environ.setdefault("LLM_PROVIDER", "mock")
os.environ.setdefault("SEED_IN_BACKGROUND", "false")
