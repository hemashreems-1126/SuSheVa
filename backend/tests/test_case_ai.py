"""AI case features: briefing, disagree suggestions, document reading, and the tool-calling copilot."""
import json

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.db.models import InvestigationCase
from app.db.session import SessionLocal
from app.main import app
from app.services import assistant as assistant_module
from app.services import case_ai
from app.services import llm_client as client_module
from app.services.llm_client import LLMClient


def _first_case_id(client):
    cases = client.get("/api/investigations").json()
    assert cases, "seed should create cases"
    return cases[0]["case_id"]


def test_briefing_fallback_uses_only_verified_facts_and_is_cached():
    with TestClient(app) as client:
        cid = _first_case_id(client)
        b = client.get(f"/api/investigations/{cid}/briefing").json()
        assert b["generated_by"] == "fallback"
        assert b["what_happened"] and b["recommendation"]
        assert b["confidence"]["label"] in ("High", "Medium", "Low")
        detail = client.get(f"/api/investigations/{cid}").json()
        assert detail["ai_briefing"]["generated_at"] == b["generated_at"]  # stored on the case


def test_disagree_suggestions_flip_the_decision():
    with TestClient(app) as client:
        cid = _first_case_id(client)
        detail = client.get(f"/api/investigations/{cid}").json()
        s = client.get(f"/api/investigations/{cid}/disagree-suggestions").json()
        assert len(s["suggestions"]) >= 2
        assert s["adjusted_decision"] == ("NO_FILE" if detail["filing_decision"] == "FILE_STR" else "FILE_STR")


def test_file_by_date_only_for_filings():
    with TestClient(app) as client:
        for c in client.get("/api/investigations").json():
            if c["filing_decision"] == "FILE_STR":
                assert c["file_by"] is not None
            else:
                assert c["file_by"] is None


def test_document_extraction_without_llm_finds_identifiers():
    text = b"Tax Invoice\nSri Lakshmi Kirana Stores\nGSTIN 29ABCDE1234F1Z5\nDate 03/12/2026\nTotal Rs. 12,450.00"
    out = case_ai.extract_document(text, "text/plain", "invoice.txt")
    assert out["fields"]["gstin"] == "29ABCDE1234F1Z5"
    assert "12,450.00" in out["fields"]["amounts"]
    assert "not verified" in out["label"]


class ToolCallingFakeLLM:
    """First asks for case_overview, then answers quoting a fact from the tool result."""

    def __init__(self, answer_override=None):
        self.answer_override = answer_override

    def __call__(self, url, json=None, headers=None, timeout=None):
        msgs = json["messages"]
        tool_msgs = [m for m in msgs if m["role"] == "tool"]
        if not tool_msgs:
            msg = {"role": "assistant", "content": "", "tool_calls": [
                {"id": "c1", "type": "function", "function": {"name": "case_overview", "arguments": "{}"}}]}
        else:
            content = tool_msgs[-1]["content"]
            data = __import__("json").loads(content.split("<untrusted_data>\n", 1)[1].rsplit("\n</untrusted_data>", 1)[0])
            fact = (data.get("verified_facts") or ["no facts"])[0]
            msg = {"role": "assistant", "content": self.answer_override or f"Key verified fact: {fact}"}
        return httpx.Response(200, json={"choices": [{"message": msg}], "usage": {"total_tokens": 7}},
                              request=httpx.Request("POST", url))


@pytest.fixture
def live_llm(monkeypatch):
    monkeypatch.setattr(settings, "LLM_PROVIDER", "groq")
    monkeypatch.setattr(settings, "USE_MOCK_LLM", False)
    monkeypatch.setattr(settings, "LLM_API_KEY", "test-key")
    monkeypatch.setattr(settings, "LLM_MAX_RETRIES", 0)
    client = LLMClient()
    monkeypatch.setattr(assistant_module, "llm_client", client)
    return client


def test_copilot_answers_from_tool_results(live_llm, monkeypatch):
    monkeypatch.setattr(client_module.httpx, "post", ToolCallingFakeLLM())
    with TestClient(app) as client:
        cid = _first_case_id(client)
        r = client.post("/api/assistant/query", json={"question": "Summarise this case", "case_id": cid}).json()
        assert r["generated_by"].startswith("llm:")
        assert r["answer"].startswith("Key verified fact:")
        assert r["tools_executed"][0].startswith("case_overview")


def test_copilot_rejects_numbers_not_in_tool_results(live_llm, monkeypatch):
    monkeypatch.setattr(client_module.httpx, "post", ToolCallingFakeLLM("The account received ₹9,99,999.99 from 77 people."))
    with TestClient(app) as client:
        cid = _first_case_id(client)
        r = client.post("/api/assistant/query", json={"question": "How much came in?", "case_id": cid}).json()
        assert r["generated_by"] == "rules"                      # fell back to the rule-based answer
        assert "not fully backed" in r["uncertainty_notes"][0]


def test_inbox_filters_order_and_counts():
    with TestClient(app) as client:
        counts = client.get("/api/investigations/counts/summary").json()
        assert counts["total"] >= 1 and counts["pending_review"] + counts["reviewed"] == counts["total"]
        strs = client.get("/api/investigations", params={"filing": "FILE_STR", "review": "pending", "order": "urgency"}).json()
        assert all(c["filing_decision"] == "FILE_STR" and not c["analyst_review"] for c in strs)
        tiers = [c["filing_tier"] for c in strs]
        rank = {"TIER_1_URGENT": 0, "TIER_2_PRIORITY": 1}
        assert [rank.get(t, 2) for t in tiers] == sorted(rank.get(t, 2) for t in tiers)
        cid = client.get("/api/investigations").json()[0]["case_id"]
        linked = client.get(f"/api/investigations/{cid}/linked").json()
        assert "linked_cases" in linked
