"""
LLM-backed reasoning used by five of the 15 agents (planner, hypothesis, document analysis, reasoning, report drafter).

Every method asks the configured LLM (Groq by default, or any OpenAI-compatible custom model) for
a JSON answer validated with Pydantic. If the LLM is not configured, fails, or returns something
invalid, the method returns the original deterministic answer, so the pipeline never breaks.
Each result says which one produced it (``generated_by``).
"""
import json
import logging
import re
from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, Field, field_validator

from app.config import settings
from app.services.llm_client import LLMUnavailable, fence, llm_client

logger = logging.getLogger(__name__)


# ------------------------------------------------------------------ response schemas
class _PlanStep(BaseModel):
    step_number: int
    agent: str
    objective: str


class PlanOut(BaseModel):
    primary_objective: str
    required_data_sources: List[str] = Field(min_length=1)
    planned_steps: List[_PlanStep] = Field(min_length=3, max_length=10)
    adaptation_reason: str


class _Hypothesis(BaseModel):
    hypothesis_id: str
    title: str
    description: str
    probability: float = Field(ge=0, le=1)
    type: Literal["SUSPICIOUS", "LEGITIMATE"]


class HypothesesOut(BaseModel):
    hypotheses: List[_Hypothesis] = Field(min_length=2, max_length=4)

    @field_validator("hypotheses")
    @classmethod
    def _needs_both_sides(cls, v):
        if not any(h.type == "LEGITIMATE" for h in v):
            raise ValueError("include at least one LEGITIMATE explanation")
        return v


class PlanAndHypothesesOut(PlanOut):
    """One call for two agents: the planner's plan and the hypothesis agent's competing explanations.
    Halves the requests per case on rate-limited free tiers; each agent still records its own step."""
    hypotheses: List[_Hypothesis] = Field(min_length=2, max_length=4)

    @field_validator("hypotheses")
    @classmethod
    def _needs_both_sides(cls, v):
        if not any(h.type == "LEGITIMATE" for h in v):
            raise ValueError("include at least one LEGITIMATE explanation")
        return v


class KycReviewOut(BaseModel):
    verdict: Literal["CONSISTENT", "INCONSISTENT", "UNCLEAR"]
    reasons: List[str] = Field(min_length=1, max_length=4)
    declared_source_of_funds: str
    follow_up: List[str] = Field(default_factory=list, max_length=3)


class _EvaluatedHypothesis(BaseModel):
    hypothesis_id: str
    status: Literal["SUPPORTED", "REFUTED", "INCONCLUSIVE", "PARTIALLY_SUPPORTED"]
    updated_probability: float = Field(ge=0, le=1)
    key_corroborating_facts: List[str] = []
    contradicting_facts: List[str] = []


class ReasoningOut(BaseModel):
    synthesis_summary: str
    evaluated_hypotheses: List[_EvaluatedHypothesis] = Field(min_length=1)
    confidence_score: float = Field(ge=0, le=1)
    needs_more_evidence: bool = False
    missing_evidence_reasons: List[str] = []


class _DraftClaim(BaseModel):
    claim_id: str
    text: str


class DraftOut(BaseModel):
    claims: List[_DraftClaim]
    modus_operandi: str


_NUM = re.compile(r"\d[\d,]*(?:\.\d+)?")


def _numbers(text: str) -> set:
    return {n.replace(",", "") for n in _NUM.findall(text or "")}


AGENT_ORDER = ["EvidenceRetrievalAgent", "GraphRelationshipAgent", "BehaviorAnalysisAgent",
               "DocumentAnalysisAgent", "ExternalIntelligenceAgent", "CaseAssemblyAgent"]


class GroqLLMService:
    """Kept under its original name; it now works with any configured provider."""

    def __init__(self):
        self.client = llm_client

    @property
    def is_mock(self) -> bool:
        return not self.client.enabled

    @property
    def model(self) -> str:
        return self.client.label

    # 1. Adaptive Investigation Planner
    def generate_adaptive_plan(self, alert: Dict[str, Any], prior_evidence: Optional[Dict[str, Any]] = None,
                               customer_info: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        """Plan for the six sub-agents. When ``customer_info`` is given, the same call also returns the
        hypothesis agent's competing hypotheses (``plan["prefetched_hypotheses"]``)."""
        alert_type = alert.get("alert_type", "ANOMALY")
        entity_id = alert.get("entity_id", "UNKNOWN")
        severity = alert.get("severity", "MEDIUM")
        combined = customer_info is not None
        cust = customer_info or {}

        try:
            system = ("You are the lead investigator in an Indian bank's AML (anti-money-laundering) unit. "
                      "Write an investigation plan for one alert. The six sub-agents run in this fixed order: "
                      + ", ".join(AGENT_ORDER) + ". Give each one a specific objective for THIS alert "
                      "(what to look for and why). Keep each objective to one sentence.")
            user = ("Alert:\n" + fence({"alert_type": alert_type, "entity_id": entity_id, "severity": severity,
                                        "trigger_reason": alert.get("trigger_reason"),
                                        "features": alert.get("features_json") or {}})
                    + "\nEvidence gathered so far (may be empty):\n" + fence(_compact_evidence(prior_evidence or {})))
            shape = ('{"primary_objective": str, "required_data_sources": [str], '
                     '"planned_steps": [{"step_number": int, "agent": str, "objective": str}] (exactly the six agents, '
                     'in order), "adaptation_reason": str')
            if combined:
                system += (" Also act as the hypothesis analyst: write 2 to 3 competing, testable hypotheses that "
                           "could explain the alert, at least one suspicious (e.g. UPI money mule, structuring below "
                           "the Rs 50,000 PAN threshold, layering) and at least one legitimate (e.g. kirana shop "
                           "collections, payroll, rent split). Probabilities are prior beliefs and sum to about 1.")
                user += "\nCustomer profile:\n" + fence({"full_name": cust.get("full_name"),
                                                         "occupation": cust.get("occupation"),
                                                         "risk_tier": cust.get("risk_tier"),
                                                         "kyc_notes": cust.get("kyc_notes")})
                shape += (', "hypotheses": [{"hypothesis_id": "H1", "title": str, "description": str, '
                          '"probability": float, "type": "SUSPICIOUS" or "LEGITIMATE"}]')
            out = self.client.complete_json(
                agent="InvestigationPlanner" + (" + HypothesisGenerationAgent" if combined else ""),
                system=system,
                user=user + "\nReturn JSON: " + shape + "}",
                schema=PlanAndHypothesesOut if combined else PlanOut,
                names=[cust["full_name"]] if cust.get("full_name") else None,
                tier="fast", max_tokens=1500,
            )
            plan = out.model_dump()
            label = f"llm:{self.client.label}"
            if combined:
                plan["prefetched_hypotheses"] = [dict(h, generated_by=label) for h in plan.pop("hypotheses")]
            plan.update(planner_mode="adaptive", alert_type=alert_type, generated_by=label)
            return plan
        except LLMUnavailable:
            pass

        # High-Fidelity Deterministic Fallback
        return {
            "planner_mode": "adaptive",
            "alert_type": alert_type,
            "primary_objective": f"Perform deep forensic investigation of {alert_type} on entity {entity_id} with multi-hop network expansion and behavioral baseline analysis.",
            "required_data_sources": [
                "Core Transaction Ledger (90-day)",
                "Entity Relationship Graph (2-hop)",
                "Historical Velocity Baselines",
                "KYC Verification Notes & Source of Wealth",
                "OFAC/PEP Intelligence Watchlists"
            ],
            "planned_steps": [
                {
                    "step_number": 1,
                    "agent": "EvidenceRetrievalAgent",
                    "objective": "Retrieve complete 90-day ledger history, historical alert records, and KYC profile."
                },
                {
                    "step_number": 2,
                    "agent": "GraphRelationshipAgent",
                    "objective": "Traverse 2-hop transaction network to uncover shell intermediaries, circular flows, or shared counterparty clusters."
                },
                {
                    "step_number": 3,
                    "agent": "BehaviorAnalysisAgent",
                    "objective": "Quantify deviation in transaction size, velocity z-scores, and sudden liquidity spikes against peer cohort."
                },
                {
                    "step_number": 4,
                    "agent": "DocumentAnalysisAgent",
                    "objective": "Extract and cross-verify declared occupation vs observed counterparty industry codes from unstructured KYC notes."
                },
                {
                    "step_number": 5,
                    "agent": "ExternalIntelligenceAgent",
                    "objective": "Screen subject and immediate counterparties against PEP, OFAC sanctions, and adverse media registers."
                },
                {
                    "step_number": 6,
                    "agent": "CaseAssemblyAgent",
                    "objective": "Synthesize all sub-agent findings into a consolidated case repository for final reasoning."
                }
            ],
            "adaptation_reason": f"Adaptive plan dynamically emphasized graph traversal and behavioral outlier z-scores due to {severity} risk trigger.",
            "generated_by": "fallback",
        }

    # 2. Hypothesis Generation Agent
    def generate_hypotheses(self, alert: Dict[str, Any], customer_info: Dict[str, Any],
                            prefetched: Optional[List[Dict[str, Any]]] = None) -> List[Dict[str, Any]]:
        if prefetched:  # already produced by the planner's combined call
            return prefetched
        alert_type = alert.get("alert_type", "ANOMALY")
        cust_name = customer_info.get("full_name", "Subject")
        occ = customer_info.get("occupation", "Professional")

        try:
            out = self.client.complete_json(
                agent="HypothesisGenerationAgent",
                system=("You are an AML intelligence analyst at an Indian bank. Write 2 to 3 competing, testable "
                        "hypotheses that could explain the alert: at least one suspicious explanation (e.g. UPI "
                        "money mule, structuring below the Rs 50,000 PAN threshold, layering) and at least one "
                        "legitimate explanation (e.g. kirana shop collections, payroll, rent split). Probabilities "
                        "are your prior beliefs and must sum to about 1."),
                user=("Alert:\n" + fence({k: alert.get(k) for k in ("alert_type", "severity", "trigger_reason", "features_json")})
                      + "\nCustomer profile:\n" + fence({"full_name": cust_name, "occupation": occ,
                                                            "risk_tier": customer_info.get("risk_tier"),
                                                            "kyc_notes": customer_info.get("kyc_notes")})
                      + '\nReturn JSON: {"hypotheses": [{"hypothesis_id": "H1", "title": str, "description": str, '
                        '"probability": float, "type": "SUSPICIOUS" or "LEGITIMATE"}]}'),
                schema=HypothesesOut,
                names=[cust_name],
            )
            return [dict(h.model_dump(), generated_by=f"llm:{self.client.label}") for h in out.hypotheses]
        except LLMUnavailable:
            pass

        # High-Fidelity Deterministic Fallback
        if alert_type == "STRUCTURING":
            return [
                {
                    "hypothesis_id": "H1",
                    "title": "Deliberate Cash Structuring (Smurfing) to Avoid PAN Reporting",
                    "description": f"Subject {cust_name} is orchestrating repeated cash deposits just beneath the ₹50,000 PAN-quoting threshold to avoid identification and conceal the source of funds.",
                    "probability": 0.72,
                    "type": "SUSPICIOUS"
                },
                {
                    "hypothesis_id": "H2",
                    "title": "Legitimate High-Volume Seasonal Commercial Revenue",
                    "description": f"Transactions reflect genuine commercial receivables consistent with {occ} operational cash flow split across multiple vendor invoices.",
                    "probability": 0.28,
                    "type": "LEGITIMATE"
                }
            ]
        elif alert_type == "LAYERING":
            return [
                {
                    "hypothesis_id": "H1",
                    "title": "Multi-Hop Pass-Through Layering Scheme",
                    "description": "Rapid pass-through of funds across intermediary accounts designed to obscure audit trail and disconnect origin from destination.",
                    "probability": 0.78,
                    "type": "SUSPICIOUS"
                },
                {
                    "hypothesis_id": "H2",
                    "title": "Inter-Company Liquidity Rebalancing",
                    "description": "Automated internal treasury transfers across corporate subsidiary accounts for payroll or liquidity optimization.",
                    "probability": 0.22,
                    "type": "LEGITIMATE"
                }
            ]
        elif alert_type == "UPI_MULE_CHAIN":
            return [
                {
                    "hypothesis_id": "H1",
                    "title": "UPI Money-Mule Account Collecting Scam Proceeds",
                    "description": "Many unrelated payers sent small UPI amounts that were moved onward within minutes — consistent with a mule account receiving fraud victims' money.",
                    "probability": 0.8,
                    "type": "SUSPICIOUS"
                },
                {
                    "hypothesis_id": "H2",
                    "title": "Account Holder is a Tricked or Recruited Victim",
                    "description": "The holder may have lent or sold account access (e.g. a fake 'job' offer) without understanding it — suspicious flow, but the response may differ (freeze and warn vs. criminal referral).",
                    "probability": 0.15,
                    "type": "SUSPICIOUS"
                },
                {
                    "hypothesis_id": "H3",
                    "title": "Legitimate Small Merchant or Group Collection",
                    "description": "A small shop or a group collection (e.g. event, rent split) receiving many UPI payments and settling them to a supplier.",
                    "probability": 0.05,
                    "type": "LEGITIMATE"
                }
            ]
        elif alert_type == "MULE_ACCOUNT":
            return [
                {
                    "hypothesis_id": "H1",
                    "title": "Compromised / Recruited Money Mule Conduit",
                    "description": "Recently dormant or low-activity personal account exhibiting sudden high-velocity inbound burst followed by immediate outbound dissipation.",
                    "probability": 0.81,
                    "type": "SUSPICIOUS"
                },
                {
                    "hypothesis_id": "H2",
                    "title": "One-Off Real Estate or Inheritance Influx",
                    "description": "Single legitimate windfall settlement disbursed into personal account followed by planned capital expenditure.",
                    "probability": 0.19,
                    "type": "LEGITIMATE"
                }
            ]
        elif alert_type == "VELOCITY_ABUSE":
            return [
                {
                    "hypothesis_id": "H1",
                    "title": "Automated Bot / Rapid Drain Attack",
                    "description": "Automated script executing micro-transactions in rapid succession to bypass single-transaction velocity controls.",
                    "probability": 0.75,
                    "type": "SUSPICIOUS"
                },
                {
                    "hypothesis_id": "H2",
                    "title": "Bulk Merchant Settlement or Payroll Batch",
                    "description": "System-generated batch disbursement triggered during normal billing cycle processing.",
                    "probability": 0.25,
                    "type": "LEGITIMATE"
                }
            ]
        else:
            return [
                {
                    "hypothesis_id": "H1",
                    "title": "Unexplained Behavioral Anomaly Consistent with Financial Crime",
                    "description": f"Statistical outlier in volume, counterparties, and timing inconsistent with historical profile for {cust_name}.",
                    "probability": 0.68,
                    "type": "SUSPICIOUS"
                },
                {
                    "hypothesis_id": "H2",
                    "title": "Normal Variance in Consumer Spending Behavior",
                    "description": "Infrequent but benign high-ticket personal purchase or emergency liquidity transfer.",
                    "probability": 0.32,
                    "type": "LEGITIMATE"
                }
            ]

    # Document Analysis Agent: read the free-text KYC file against what the account actually does.
    def review_kyc_profile(self, customer: Dict[str, Any], behaviour: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """Returns the LLM's reading of the KYC notes, or None (the agent then keeps its keyword checks).
        Informational only: it is shown to the investigator and the reasoning agent, and never changes the
        risk score or the filing decision."""
        name = customer.get("full_name")
        try:
            out = self.client.complete_json(
                agent="DocumentAnalysisAgent",
                system=("You are a KYC analyst at an Indian bank. Read the customer's KYC file and decide whether "
                        "the account's observed activity is consistent with the declared occupation and source of "
                        "funds. Quote only facts given. Give short reasons and at most three follow-up documents "
                        "to request (e.g. GST returns, ITR, salary slips, rent agreement)."),
                user=("KYC file:\n" + fence({"occupation": customer.get("occupation"), "risk_tier": customer.get("risk_tier"),
                                             "country": customer.get("country"), "is_pep": customer.get("is_pep"),
                                             "kyc_notes": customer.get("kyc_notes"), "full_name": name})
                      + "\nObserved activity (behaviour agent):\n" + fence(_compact_evidence(behaviour or {}))
                      + '\nReturn JSON: {"verdict": "CONSISTENT"|"INCONSISTENT"|"UNCLEAR", "reasons": [str], '
                        '"declared_source_of_funds": str, "follow_up": [str]}'),
                schema=KycReviewOut,
                names=[name] if name else None,
                tier="fast", max_tokens=700,
            )
            return dict(out.model_dump(), generated_by=f"llm:{self.client.label}")
        except LLMUnavailable:
            return None

    # 3. Analysis & Reasoning Agent
    def analyze_and_reason(
        self,
        assembled_case: Dict[str, Any],
        hypotheses: List[Dict[str, Any]],
        iteration_count: int
    ) -> Dict[str, Any]:
        try:
            names = []
            cust = (assembled_case.get("customer") or assembled_case.get("customer_data") or {})
            if isinstance(cust, dict) and cust.get("full_name"):
                names.append(cust["full_name"])
            out = self.client.complete_json(
                agent="AnalysisReasoningAgent",
                system=("You are a senior AML forensic investigator. Test each hypothesis against the evidence the "
                        "sub-agents gathered. Cite concrete facts from the evidence (amounts, counts, z-scores, "
                        "counterparties) exactly as they appear; do not invent any. Say needs_more_evidence=true "
                        "only if a specific, obtainable piece of evidence would change the conclusion. You do NOT "
                        "decide whether to file an STR; a separate rule-based agent does that."),
                user=("Evidence gathered by the sub-agents (summary):\n" + fence(_compact_evidence(assembled_case))
                      + "\nHypotheses:\n" + fence(hypotheses)
                      + f"\nInvestigation iteration: {iteration_count}"
                      + '\nReturn JSON: {"synthesis_summary": str, "evaluated_hypotheses": [{"hypothesis_id": str, '
                        '"status": "SUPPORTED"|"REFUTED"|"INCONCLUSIVE"|"PARTIALLY_SUPPORTED", "updated_probability": float, '
                        '"key_corroborating_facts": [str], "contradicting_facts": [str]}], "confidence_score": float, '
                        '"needs_more_evidence": bool, "missing_evidence_reasons": [str]}'),
                tier="strong", max_tokens=1500,
                schema=ReasoningOut,
                names=names,
            )
            result = out.model_dump()
            # Never loop more than the configured maximum, whatever the LLM says.
            if iteration_count >= settings.MAX_INVESTIGATION_LOOPS - 1:
                result["needs_more_evidence"] = False
            result["generated_by"] = f"llm:{self.client.label}"
            return result
        except LLMUnavailable:
            pass

        # High-Fidelity Deterministic Fallback
        evidence = assembled_case.get("evidence", {})
        graph = assembled_case.get("graph_data", {})
        behavior = assembled_case.get("behavior_data", {})
        intel = assembled_case.get("intelligence_data", {})
        doc = assembled_case.get("document_data", {})
        
        is_high_risk = (
            graph.get("high_risk_connections_count", 0) > 0 or
            intel.get("sanctions_match", False) or
            intel.get("pep_match", False) or
            behavior.get("velocity_z_score", 0.0) > 2.5 or
            behavior.get("amount_z_score", 0.0) > 2.0
        )

        needs_loop = False
        missing_reasons = []
        if iteration_count < 1 and not intel.get("screened", False):
            needs_loop = True
            missing_reasons.append("External intelligence screening incomplete for secondary counterparties.")

        h1_prob = 0.84 if is_high_risk else 0.22
        h2_prob = 1.0 - h1_prob

        return {
            "synthesis_summary": (
                (f"Preliminary synthesis: the evidence leans towards H1 (suspicious). " if is_high_risk
                 else f"Preliminary synthesis: the evidence does not clearly support H1; a legitimate explanation remains plausible. ")
                + f"The final file / don't-file decision is made by the deterministic Filing Decision agent from evidence-linked red flags. "
                f"Graph analysis detected {graph.get('total_counterparties', 0)} counterparties with {graph.get('high_risk_connections_count', 0)} flagged hops. "
                f"Behavioral z-score velocity stands at {behavior.get('velocity_z_score', 0.0):.2f}, indicating significant statistical deviation from customer baseline."
            ),
            "evaluated_hypotheses": [
                {
                    "hypothesis_id": "H1",
                    "status": "SUPPORTED" if is_high_risk else "REFUTED",
                    "updated_probability": round(h1_prob, 2),
                    "key_corroborating_facts": [
                        f"Velocity z-score: {behavior.get('velocity_z_score', 0.0):.2f} exceeds threshold",
                        f"Graph shortest path to high risk cluster: {graph.get('shortest_path_to_watchlist', 'N/A')}",
                        f"Adverse intelligence flags: {intel.get('flag_summary', 'None')}"
                    ],
                    "contradicting_facts": [
                        "Declared KYC occupation partially aligns with transaction description"
                    ]
                },
                {
                    "hypothesis_id": "H2",
                    "status": "REFUTED" if is_high_risk else "SUPPORTED",
                    "updated_probability": round(h2_prob, 2),
                    "key_corroborating_facts": [
                        "Valid KYC verification status on file"
                    ],
                    "contradicting_facts": [
                        f"Unusually high outbound pass-through ratio of {behavior.get('outbound_ratio', 0.85)*100:.1f}% within 24h"
                    ]
                }
            ],
            "confidence_score": 0.89,
            "needs_more_evidence": needs_loop,
            "missing_evidence_reasons": missing_reasons,
            "generated_by": "fallback",
        }

    # 4. SAR / Report Drafting Agent
    # 6. STR narrative drafting — the LLM may only re-word evidence-linked claims
    MODUS_OPERANDI = {
        "UPI_MULE_CHAIN": (
            "Several unrelated individuals transferred small amounts to the subject account through UPI. "
            "Shortly afterwards the balance was moved onward to other accounts, leaving little behind. "
            "This is consistent with the account being used as a money-mule conduit for scam proceeds."
        ),
        "STRUCTURING": (
            "Cash was deposited in a series of amounts kept just below the PAN-quoting threshold, which avoids "
            "identification of the depositor. Splitting deposits this way is a recognised structuring typology."
        ),
        "MULE_ACCOUNT": (
            "A large credit was received and almost the same amount was sent out again soon after, so the account "
            "acted as a pass-through rather than holding the funds for any stated purpose."
        ),
        "LAYERING": (
            "Funds were passed through a chain of accounts in quick succession, each forwarding most of what it "
            "received. This obscures the link between where the money came from and where it ends up."
        ),
        "VELOCITY_ABUSE": (
            "A burst of transactions was made within a very short time, which is inconsistent with ordinary "
            "personal or business activity and suggests automated or coordinated movement of funds."
        ),
        "FAN_IN_AGGREGATION": (
            "Funds from many different accounts were collected into the subject account, a pattern used to pool "
            "proceeds before moving them on."
        ),
        "FAN_OUT_DISPERSION": (
            "Funds were spread from the subject account to many different beneficiaries, a pattern used to break up "
            "proceeds and make them harder to trace."
        ),
    }

    def draft_str_narrative(
        self,
        fact_sheet: Dict[str, Any],
        alert: Dict[str, Any],
        customer: Dict[str, Any],
        decision: Dict[str, Any],
    ) -> Dict[str, Any]:
        alert_type = alert.get("alert_type", "ANOMALY")
        base_claims = [dict(c) for c in fact_sheet.get("claims", [])]
        modus = self.MODUS_OPERANDI.get(
            alert_type,
            "The activity is a statistical outlier compared with the customer's usual behaviour and declared profile.",
        )

        if base_claims:
            try:
                out = self.client.complete_json(
                    agent="ReportDraftingAgent",
                    system=("You are a compliance officer drafting a Suspicious Transaction Report (or a closure memo) "
                            "for FIU-IND. Rewrite each claim in clear, formal English for the report. Keep every number, "
                            "amount and count EXACTLY as written in the original claim and add no new facts or numbers. "
                            "Then write the modus operandi: 2-3 sentences describing the pattern, with NO numbers."),
                    user=("Report context:\n" + fence({"alert_type": alert_type, "decision": decision.get("decision"),
                                                        "tier": decision.get("tier")})
                          + "\nClaims (verified against the ledger):\n"
                          + fence([{"claim_id": c["claim_id"], "text": c["text"]} for c in base_claims])
                          + '\nReturn JSON: {"claims": [{"claim_id": str, "text": str}], "modus_operandi": str}'),
                    schema=DraftOut,
                    names=[customer.get("full_name")] if customer.get("full_name") else None,
                    tier="strong", max_tokens=1500,
                )
                rewritten = {c.claim_id: c.text for c in out.claims}
                kept_original = 0
                for c in base_claims:
                    new = (rewritten.get(c["claim_id"]) or "").strip()
                    # Only the wording may change. If the LLM altered or added any number, keep the original
                    # sentence (the fact checker would reject it anyway).
                    if new and _numbers(new) == _numbers(c["text"]):
                        c["text"] = new
                    else:
                        kept_original += 1
                mo = out.modus_operandi.strip()
                if not mo or _NUM.search(mo):
                    mo = modus
                return {"claims": base_claims, "modus_operandi": mo, "drafted_by": f"llm:{self.client.label}",
                        "claims_kept_verbatim": kept_original}
            except LLMUnavailable:
                pass

        return {"claims": base_claims, "modus_operandi": modus, "drafted_by": "deterministic-template"}


_BULKY_KEYS = {"nodes", "edges", "transactions", "raw_transactions", "ledger", "chronological_flow", "paths",
               "transaction_history", "counterparties", "records", "rows", "timeline"}


def _compact_evidence(case: Dict[str, Any]) -> Any:
    """A small summary of the evidence for the reasoning prompt: scalar findings and short lists only.
    Keeps the prompt within free-tier per-minute token limits (about 1-2k tokens instead of 6k+)."""
    def walk(obj: Any, depth: int = 0) -> Any:
        if isinstance(obj, dict):
            out = {}
            for k, v in obj.items():
                if k in _BULKY_KEYS:
                    if isinstance(v, (list, dict)):
                        out[f"{k}_count"] = len(v)
                    continue
                if depth >= 3 and isinstance(v, (dict, list)):
                    continue
                out[k] = walk(v, depth + 1)
            return out
        if isinstance(obj, list):
            return [walk(v, depth + 1) for v in obj[:5]]
        if isinstance(obj, str) and len(obj) > 200:
            return obj[:200] + "…"
        if isinstance(obj, float):
            return round(obj, 3)
        return obj
    return walk(case)


def _trim(obj: Any, max_list: int = 25, max_str: int = 600) -> Any:
    """Keep prompts small: cap long lists and strings."""
    if isinstance(obj, dict):
        return {k: _trim(v, max_list, max_str) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_trim(v, max_list, max_str) for v in obj[:max_list]]
    if isinstance(obj, str) and len(obj) > max_str:
        return obj[:max_str] + "…"
    return obj


llm_service = GroqLLMService()
