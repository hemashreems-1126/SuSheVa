"""
AI work done for the investigator on each finished case:

* ``build_briefing``: a plain-English briefing (what happened, why it matters, the recommendation,
  confidence, what the AI was unsure about), written only from claims the fact checker VERIFIED.
  Any number in the LLM's text must appear in those claims, otherwise the deterministic briefing is used.
* ``disagree_suggestions``: likely reasons an analyst might disagree, so a disagreement is one click.
* ``extract_document``: reads an uploaded PDF / image / text file and pulls out fields (business name,
  GSTIN, PAN, dates, amounts). Results are labelled "from customer document", never "verified".
"""
from __future__ import annotations

import datetime
import io
import re
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field
from sqlalchemy.orm.attributes import flag_modified

from app.services.llm_client import LLMUnavailable, fence, llm_client

_NUM = re.compile(r"\d[\d,]*(?:\.\d+)?")


def _numbers(text: str) -> set:
    return {n.replace(",", "") for n in _NUM.findall(text or "") if len(n.replace(",", "")) > 1}


DECISION_LABEL = {
    "FILE_STR": "File an STR with FIU-IND",
    "NO_FILE": "Don't file: close with a written memo",
}
TIER_LABEL = {
    "TIER_1_URGENT": "Tier 1 (urgent)",
    "TIER_2_PRIORITY": "Tier 2 (priority)",
    "TIER_3_STANDARD": "Tier 3 (standard)",
}


class BriefingOut(BaseModel):
    what_happened: str
    why_it_matters: str
    recommendation: str
    uncertainties: List[str] = Field(default_factory=list, max_length=4)


def _verified_claims(nar: Dict[str, Any]) -> List[Dict[str, Any]]:
    return [c for c in (nar.get("claims") or []) if c.get("status") == "VERIFIED"]


def _confidence(case) -> Dict[str, Any]:
    """Confidence shown to the analyst: the reasoning agent's confidence, adjusted down when the
    fact checker had to drop claims or a legitimate explanation still has real weight."""
    reasoning = case.reasoning_json or {}
    conf = float(reasoning.get("confidence_score") or 0.75)
    nar = case.sar_narrative_json or {}
    ver = nar.get("verification") or {}
    total, verified = ver.get("total_claims") or 0, ver.get("verified_claims") or 0
    notes = []
    if total and verified < total:
        conf -= 0.15
        notes.append(f"{total - verified} claim(s) could not be verified")
    legit_ids = {h.get("hypothesis_id") for h in (case.hypotheses_json or []) if h.get("type") == "LEGITIMATE"}
    legit_weight = max([float(h.get("updated_probability") or 0) for h in (reasoning.get("evaluated_hypotheses") or [])
                        if h.get("hypothesis_id") in legit_ids] or [0.0])
    if case.filing_decision == "FILE_STR" and legit_weight >= 0.3:
        conf -= 0.1
        notes.append("a legitimate explanation still has real weight")
    conf = max(0.05, min(0.99, conf))
    label = "High" if conf >= 0.8 else ("Medium" if conf >= 0.6 else "Low")
    return {"score": round(conf, 2), "label": label, "notes": notes}


def _fallback_briefing(case, nar: Dict[str, Any]) -> Dict[str, Any]:
    facts = _verified_claims(nar)
    grounds = nar.get("grounds_of_suspicion") or []
    decision = case.filing_decision or nar.get("filing_decision") or "PENDING"
    what = " ".join(c["text"] for c in facts[:3]) or (case.headline or "The alert was investigated.")
    if grounds:
        why = "Red flags: " + "; ".join(g.get("description", "").rstrip(".") for g in grounds[:3]) + "."
    else:
        why = "No strong red flags were confirmed in the transactions around this alert."
    rec = DECISION_LABEL.get(decision, decision)
    if decision == "FILE_STR" and case.filing_tier:
        rec += f", {TIER_LABEL.get(case.filing_tier, case.filing_tier)}"
    rec += "."
    unc = []
    ver = nar.get("verification") or {}
    if ver.get("unverified_claims"):
        unc.append(f"{ver['unverified_claims']} claim(s) failed the ledger check and were left out.")
    if decision == "FILE_STR":
        unc.append("A legitimate business explanation was considered and judged less likely; check the KYC profile.")
    return {"what_happened": what, "why_it_matters": why, "recommendation": rec, "uncertainties": unc,
            "generated_by": "fallback"}


def build_briefing(db, case, force: bool = False) -> Dict[str, Any]:
    nar = dict(case.sar_narrative_json or {})
    if nar.get("ai_briefing") and not force:
        return nar["ai_briefing"]
    facts = _verified_claims(nar)
    base = _fallback_briefing(case, nar)
    result = base
    if facts:
        allowed = set().union(*(_numbers(c["text"]) for c in facts))
        try:
            out = llm_client.complete_json(
                agent="CaseBriefingAgent",
                system=("You brief an AML analyst at an Indian bank in plain English (short sentences, no jargon). "
                        "Explain what happened, why it matters, and the recommendation exactly as given. Use ONLY the "
                        "verified facts provided; copy any number exactly; add no new numbers. List up to 3 things a "
                        "careful reviewer should double-check."),
                user=("Case:\n" + fence({"subject": case.subject_name, "alert_type": nar.get("alert_type"),
                                         "recommendation": base["recommendation"],
                                         "red_flags": [g.get("description") for g in nar.get("grounds_of_suspicion") or []]})
                      + "\nVerified facts:\n" + fence([c["text"] for c in facts])
                      + '\nReturn JSON: {"what_happened": str, "why_it_matters": str, "recommendation": str, '
                        '"uncertainties": [str]}'),
                schema=BriefingOut,
                names=[case.subject_name] if case.subject_name else None,
            )
            text = " ".join([out.what_happened, out.why_it_matters, out.recommendation, *out.uncertainties])
            if _numbers(text) <= allowed:
                result = dict(out.model_dump(), recommendation=base["recommendation"],
                              generated_by=f"llm:{llm_client.label}")
        except LLMUnavailable:
            pass
    result["confidence"] = _confidence(case)
    result["generated_at"] = datetime.datetime.utcnow().isoformat()
    nar["ai_briefing"] = result
    case.sar_narrative_json = nar
    flag_modified(case, "sar_narrative_json")
    db.commit()
    return result


class SuggestionsOut(BaseModel):
    suggestions: List[str] = Field(min_length=1, max_length=4)


def disagree_suggestions(case) -> Dict[str, Any]:
    nar = case.sar_narrative_json or {}
    decision = case.filing_decision or nar.get("filing_decision")
    if decision == "FILE_STR":
        base = ["Legitimate business activity (e.g. shop or merchant collections) explains the pattern",
                "Payers are known, regular counterparties, not strangers",
                "Amounts are too small or too few to justify an STR",
                "A fact in the report is wrong"]
        target = "NO_FILE"
    else:
        base = ["Pass-through of funds looks like a mule account",
                "Activity is far outside the customer's declared profile",
                "Linked to accounts already reported in other cases",
                "A fact in the report is wrong"]
        target = "FILE_STR"
    generated_by = "fallback"
    try:
        out = llm_client.complete_json(
            agent="DisagreeSuggestionAgent",
            system=("An AML analyst is reviewing an AI recommendation. Suggest up to 3 short, specific reasons the analyst "
                    "might DISAGREE with it, based on weaknesses in this case. Each reason under 15 words, no numbers."),
            user=("Recommendation: " + DECISION_LABEL.get(decision or "", str(decision)) + "\nRed flags and facts:\n"
                  + fence({"red_flags": [g.get("description") for g in nar.get("grounds_of_suspicion") or []],
                           "facts": [c.get("text") for c in _verified_claims(nar)][:8]})
                  + '\nReturn JSON: {"suggestions": [str]}'),
            schema=SuggestionsOut,
        )
        llm = [s for s in out.suggestions if not _NUM.search(s)]
        if llm:
            base = llm[:3] + ["A fact in the report is wrong"]
            generated_by = f"llm:{llm_client.label}"
    except LLMUnavailable:
        pass
    return {"suggestions": base, "adjusted_decision": target, "generated_by": generated_by}


# --------------------------------------------------------------------------- documents
GSTIN = re.compile(r"\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b")
PAN = re.compile(r"\b[A-Z]{5}\d{4}[A-Z]\b")
DATE = re.compile(r"\b(?:\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}-\d{2}-\d{2})\b")
AMOUNT = re.compile(r"(?:₹|Rs\.?|INR)\s?([\d,]+(?:\.\d{1,2})?)")


class DocFieldsOut(BaseModel):
    document_type: str
    business_or_person_name: Optional[str] = None
    gstin: Optional[str] = None
    pan: Optional[str] = None
    dates: List[str] = []
    amounts: List[str] = []
    summary: str


def _extract_text(data: bytes, content_type: str, filename: str) -> Dict[str, Any]:
    name = (filename or "").lower()
    if content_type == "application/pdf" or name.endswith(".pdf"):
        try:
            from pypdf import PdfReader
            reader = PdfReader(io.BytesIO(data))
            text = "\n".join((p.extract_text() or "") for p in reader.pages[:20])
            return {"text": text, "method": "pdf_text"}
        except Exception as exc:
            return {"text": "", "method": "pdf_text_failed", "note": str(exc)[:120]}
    if content_type.startswith("image/") or name.endswith((".png", ".jpg", ".jpeg")):
        try:
            import pytesseract
            from PIL import Image
            return {"text": pytesseract.image_to_string(Image.open(io.BytesIO(data))), "method": "ocr"}
        except Exception:
            return {"text": "", "method": "ocr_unavailable",
                    "note": "OCR (Tesseract) is not installed on this server, so image text could not be read."}
    if name.endswith((".txt", ".md", ".csv", ".json")) or content_type.startswith("text/"):
        return {"text": data.decode("utf-8", errors="ignore"), "method": "plain_text"}
    return {"text": "", "method": "not_read", "note": "This file type isn't read automatically; open it to review."}


def extract_document(data: bytes, content_type: str, filename: str) -> Dict[str, Any]:
    got = _extract_text(data, content_type or "", filename)
    text = (got.get("text") or "")[:15000]
    fields = {
        "document_type": "unknown",
        "business_or_person_name": None,
        "gstin": (GSTIN.findall(text) or [None])[0],
        "pan": (PAN.findall(text) or [None])[0],
        "dates": sorted(set(DATE.findall(text)))[:8],
        "amounts": sorted(set(AMOUNT.findall(text)))[:8],
        "summary": (text.strip().splitlines() or [""])[0][:200],
    }
    generated_by = "pattern_match"
    if text.strip():
        try:
            out = llm_client.complete_json(
                agent="DocumentReadingAgent",
                system=("Read a document a bank customer uploaded (invoice, GST certificate, salary slip, rent agreement, "
                        "bank statement, ID). Extract the fields exactly as written. Use null when a field is absent. "
                        "Do not guess."),
                user="Document text:\n" + fence(text) +
                     '\nReturn JSON: {"document_type": str, "business_or_person_name": str|null, "gstin": str|null, '
                     '"pan": str|null, "dates": [str], "amounts": [str], "summary": str}',
                schema=DocFieldsOut,
            )
            llm_fields = out.model_dump()
            # Keep only identifiers that really occur in the text.
            for key in ("gstin", "pan", "business_or_person_name"):
                if llm_fields.get(key) and llm_fields[key] not in text:
                    llm_fields[key] = fields.get(key)
            llm_fields["amounts"] = [a for a in llm_fields.get("amounts", []) if a.replace("₹", "").strip() in text] or fields["amounts"]
            fields = llm_fields
            generated_by = f"llm:{llm_client.label}"
        except LLMUnavailable:
            pass
    return {"fields": fields, "text_method": got.get("method"), "note": got.get("note"),
            "characters_read": len(text), "generated_by": generated_by,
            "label": "From customer document (not verified against the ledger)"}
