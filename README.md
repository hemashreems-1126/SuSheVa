# 🛡️ SentinelGraph · AI-first edition

**An India-first AML investigation desk for Susheva Bank. AI agents investigate every alert end to end; the investigator only reviews. And the AI still has to prove every claim it makes.**

[![CI](https://github.com/hemashreems-1126/sentinelgraph-ai-agentic/actions/workflows/ci.yml/badge.svg)](https://github.com/hemashreems-1126/sentinelgraph-ai-agentic/actions/workflows/ci.yml)
![Python](https://img.shields.io/badge/Python-3.11-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![LangGraph](https://img.shields.io/badge/LangGraph-15%20agents-FF6B6B)
![Groq](https://img.shields.io/badge/LLM-Groq%20%7C%20any%20OpenAI--compatible-F55036)
![React](https://img.shields.io/badge/React%20%2B%20TypeScript-61DAFB?logo=react&logoColor=black)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL%20%7C%20SQLite-336791?logo=postgresql&logoColor=white)

> This repository is the **AI-first edition**. The original release lives at
> [hemashreems-1126/sentinelgraph-ai](https://github.com/hemashreems-1126/sentinelgraph-ai) and is unchanged.
> Same dataset, same 7 AML patterns, same 15 agents, same fact checker. What changed is *who does the work*.

![Overview: AI has investigated the alerts; the analyst sees what is waiting](docs/screenshots/overview.jpg)

## In one minute

1. A synthetic Indian bank ledger is generated with **7 money-laundering patterns** plus legitimate look-alikes.
2. Rules and ML models raise **alerts**; triage ranks them.
3. A background worker sends **every alert** to **15 LangGraph agents**, which plan, gather evidence, map the money,
   reason with an LLM, score risk, decide *File STR (Tier 1/2/3)* or *Don't file*, and draft the report.
4. A **deterministic fact checker** re-computes every claim from the ledger. An unproven number locks approval.
5. The **investigator** opens a finished case, reads the AI briefing, asks the copilot if needed, and clicks
   **Approve** or **Disagree** (with an AI-suggested reason).
6. Every agent step, LLM call and human action goes into a **SHA-256 hash chain**. The share of AI vs human steps
   is measured from that chain, not claimed.

## Deploy (one link)

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/hemashreems-1126/SuSheVa)

One Docker service (`Dockerfile` at the repo root) builds the React app and serves it from the FastAPI backend, so
the app and its API share one address. On Render: click the button, paste your Groq key into `LLM_API_KEY`, and
click **Apply**. The free plan sleeps after 15 minutes without visitors; the first visit after that takes about a
minute while it wakes up and recreates the demo data.

## The problem

Indian banks, payment aggregators, NBFCs and fintechs must investigate suspicious activity and file
**Suspicious Transaction Reports (STRs) with FIU-IND** under the PMLA. In practice:

- **Analysts drown in false alarms.** Industry estimates put 85–95% of transaction-monitoring alerts as false positives, with each alert taking 20–60 minutes to review ([Facctum](https://www.facctum.com/blog/aml-false-positive-report)).
- **Mule accounts are the backbone of UPI fraud.** RBI built [MuleHunter.AI](https://www.business-standard.com/amp/finance/news/what-is-mulehunter-ai-rbi-s-latest-tool-against-financial-fraud-explained-124120600865_1.html) to detect them, and mule networks were named the hardest fraud threat for Indian firms in 2026 ([India Fraud Report 2026](https://www.newkerala.com/news/a/mule-networks-biggest-fraud-threat-indian-firms-india-258.htm)).

**Who feels it:** compliance analysts and the PMLA *Principal Officer*, above all at small and
mid-sized Indian institutions, which have the same legal duties as big banks but not the budget.

### What already exists, and the gap

Agentic AML investigation tools already exist: Hawk's AML Investigative Agent, Unit21's agents, Lucinity's Luci copilot,
and Quantexa's entity-resolution graphs. They make investigations *faster*. SentinelGraph targets three things they leave open:

| Gap | Why it matters | What SentinelGraph does |
|---|---|---|
| **Nobody checks the AI's facts.** A hallucinated number in an STR is a regulatory problem, and vendor accuracy claims are self-reported. | Regulators expect explainable, validated outputs; US model-risk guidance (SR 26-2) even excludes agentic AI from its scope. | Every report sentence is an **evidence-linked claim**. A deterministic **fact checker** re-computes each one from the ledger and **blocks sign-off** if anything is unsupported. |
| **Tools help you file more, not better.** | FATF discourages *defensive filing* (low-quality "just-in-case" STRs) and has [suggested tiered STRs](https://sumsub.com/media/news/fatf-tiered-system-for-suspicious-transaction-reports/). | A **filing decision**: *File STR (Tier 1/2/3)* or *Don't file*, with a **documented closure memo**. |
| **Built for FinCEN, not FIU-IND.** | UPI mule chains and India's cash rules differ from US typologies. | **UPI mule-chain** and **₹50,000 PAN-threshold structuring** rules; an FIU-IND-style STR draft. |

**Where it sits:** SentinelGraph works *after* money has moved. It is not real-time payment blocking. It helps the analyst catch the
mule network quickly, freeze what is left, and protect the next victims.

---

## How it works (from scratch)

```mermaid
flowchart LR
    G[(Synthetic ledger<br/>7 patterns + look-alikes)] --> M[Detection<br/>India rules + Isolation Forest/LOF]
    M --> T[Triage]
    T --> W[[Auto-investigation worker]]
    W --> A["15 LangGraph agents<br/>(4 use the LLM)"]
    A --> F["Filing decision<br/>File STR tier / Don't file"]
    F --> D["STR draft<br/>LLM may only re-word"]
    D --> C["Fact checker<br/>recomputes every claim"]
    C --> H["SHA-256 audit chain"]
    H --> B["AI briefing + copilot"]
    B --> R(["Investigator: Approve / Disagree<br/>(the ~10% human part)"])
```

### 1. The data: 7 AML patterns

`backend/app/services/data_generator.py` builds customers, accounts and INR transactions (UPI, IMPS, NEFT, card, cash).
Criminal networks are injected using seven patterns:

| # | Pattern | What it looks like |
|---|---|---|
| 1 | `STRUCTURING` | Cash split into deposits just under the ₹50,000 PAN-quoting threshold |
| 2 | `VELOCITY_ABUSE` | A burst of payments in a very short time |
| 3 | `LAYERING` | Money passed quickly through a chain of accounts to hide its origin |
| 4 | `FAN_IN_AGGREGATION` | Many senders pay one account within 24 hours |
| 5 | `FAN_OUT_DISPERSION` | One account pays many within 24 hours |
| 6 | `CYCLE_TOPOLOGY` | Money leaves and comes back in a loop |
| 7 | `UPI_MULE_CHAIN` | Scam-victim money hopping through mule accounts over UPI |

It also creates **legitimate look-alikes** (kirana shops collecting UPI, payroll runs, rent splits, cash businesses),
so no rule looks perfect. The ground-truth labels are **hidden from the agents** and used only for evaluation.

### 2. Detection and triage

India-specific rules (structuring, velocity, pass-through, fan-in/out, UPI mule chains) plus Isolation Forest / LOF
anomaly models raise alerts (`services/monitor.py`, `services/anomaly_engine.py`); `services/triage.py` ranks them.

### 3. The 15 agents (unchanged)

`backend/app/agents/workflow.py`, in order:

| # | Agent | Job | Uses the LLM? |
|---|---|---|---|
| 1 | Supervisor | Starts and routes the investigation (can loop back for more evidence) | – |
| 2 | Planner | Writes the investigation plan for this alert | **Yes** |
| 3 | Hypothesis | Competing explanations: suspicious *and* legitimate | **Yes** (same call as the planner) |
| 4 | Evidence retrieval | Pulls the ledger rows | – |
| 5 | Graph relationship | Maps who paid whom (2 hops), cycles, watchlist paths | – |
| 6 | Behaviour analysis | Compares with the account's own 45-day baseline | – |
| 7 | Document analysis | Reads the KYC notes and checks them against the account's activity (informational) | **Yes** |
| 8 | External intelligence | PEP / sanctions screening (mock feed) | – |
| 9 | Case assembly | Combines all findings | – |
| 10 | Reasoning | Tests each hypothesis against the evidence | **Yes** |
| 11 | Risk scoring | Deterministic weighted score (ranking only) | – |
| 12 | Filing decision | *File STR Tier 1/2/3* or *Don't file* + written reasons | – |
| 13 | Report drafter | STR or closure memo (LLM may only re-word verified claims) | **Yes** |
| 14 | Fact checker | Recomputes every claim from the ledger; blocks approval if any fails | – (by design) |
| 15 | Auditing | SHA-256 hash-chains every step | – (by design) |

Agents without the LLM are still AI/automation: rules, statistics, graph analysis and ML. The fact checker and the audit
chain stay deterministic on purpose: an AI must not grade its own homework.

### Why 15 agents and not one big LLM call?

A fair question, because only 5 of the 15 agents call the LLM, and they make 4 calls per case. Honestly, most of
the "agents" are pipeline stages. Keeping them separate still earns its place:

- **Different jobs need different tools.** Graph traversal (NetworkX), baselines (statistics) and anomaly scores
  (Isolation Forest) are exact and cheap in code. An LLM would be slower, cost tokens and could get the arithmetic wrong.
- **Each step is audited on its own.** The regulator-facing audit chain records what each agent saw and concluded. One
  prompt that does everything leaves one opaque entry.
- **The AI can't check itself.** The filing decision and the fact checker are separate from the LLM agents, so a
  hallucinated number is caught by code that never trusted the LLM.
- **It degrades gracefully.** When the free tier runs out, only the 5 LLM agents fall back to built-in logic; the other
  10 never needed the LLM.
- **The loop.** Reasoning can send the case back for more evidence, which only works if evidence gathering is a separate step.

Where separating them only cost tokens, they now share: the planner and hypothesis agent use one LLM call.

## AI does ~90% of the work, the human ~10%

| Work | Who does it now |
|---|---|
| Notice the alert, triage it, start the investigation | **AI**: background worker (`services/automation.py`), highest priority first |
| Plan, hypotheses, evidence, money trail, reasoning, risk, filing decision, STR draft | **AI**: the 15 agents, with the LLM in 5 of them (4 calls per case) |
| Check every number in the report | **AI**: deterministic fact checker |
| Explain the case in plain English | **AI**: briefing written only from verified facts |
| Answer the analyst's questions | **AI**: tool-calling copilot over the case's data |
| Read uploaded documents (GSTIN, PAN, dates, amounts) | **AI**: document reading (PDF text, OCR if installed, LLM) |
| Suggest reasons to disagree | **AI** |
| Work out the STR deadline (7 working days) | **AI** |
| **Approve or disagree; Principal Officer signs off STRs** | **Human** |

**How the split is measured, not claimed:** each agent step, LLM call and human action is one entry in the case's
SHA-256 audit chain. Entries written by a compliance officer count as human; everything else counts as AI.
The Overview page and each case's Audit tab show the result (`GET /api/automation/ai-share`).
A freshly investigated case is 100% AI until someone reviews it; a reviewed case is typically around 95% AI,
because one approval is one entry among roughly 20.

## The language model: Groq, or your own model

All LLM calls go through one client (`backend/app/services/llm_client.py`):

| Setting | Groq (default) | Your own / custom model | No LLM |
|---|---|---|---|
| `LLM_PROVIDER` | `groq` | `openai_compatible` | `mock` |
| `LLM_API_KEY` | your Groq key | optional | – |
| `LLM_BASE_URL` | (automatic) | e.g. `http://localhost:11434/v1` (Ollama), vLLM, LM Studio, a bank-hosted fine-tuned model | – |
| `LLM_MODEL` | `openai/gpt-oss-120b` | e.g. `llama3.1` | – |
| `LLM_FAST_MODEL` | `openai/gpt-oss-20b` (automatic) | optional second model; `same` = one model | – |

Guardrails:

- **Validated JSON only.** Every answer must match a Pydantic schema; one repair attempt, then the original
  deterministic logic takes over (`mode: fallback`). The app never breaks because the LLM is down.
- **Numbers can't change.** The drafter, briefing and copilot are checked: a number not present in the verified
  facts or tool results means the AI text is discarded.
- **Privacy.** Customer names, PAN, phones, e-mails and account IDs are masked before data goes to an external API,
  and un-masked in the answer. A model on localhost or a private network is not masked (`LLM_MASK_PII=auto`).
  This is also why banks may prefer a self-hosted custom model: data never leaves the bank.
- **Prompt-injection defence.** Transaction remarks, KYC notes and documents are fenced as untrusted data;
  the model is told never to follow instructions inside them.
- **Built for the free tier.** Groq's free plan limits each model separately (gpt-oss-120b and gpt-oss-20b: 8,000
  tokens/min, 30 requests/min, 1,000 requests/day, 200,000 tokens/day). So:
  - heavy work (reasoning, STR drafting, copilot) goes to `LLM_MODEL`; quick work (plan + hypotheses, briefings,
    document fields) goes to `LLM_FAST_MODEL`, and each falls over to the other on a 429;
  - every response's `x-ratelimit-*` headers are read, and the next call waits only until its tokens fit
    (seconds, not minutes);
  - the planner and the hypothesis agent share **one** call (both agents still record their own step);
  - the reasoning agent gets a compact evidence summary (~1k tokens instead of ~3.5k);
  - at most `LLM_CONCURRENCY` (2) calls run at once, and background investigations leave 15% of each model's daily
    requests for the investigator's own questions (`LLM_INTERACTIVE_RESERVE`).

  In a simulation of those limits, 25 investigations made 100 LLM calls: all 100 succeeded with zero 429s, using about
  5,800 tokens per case. That is roughly **65 fully AI-investigated cases a day** on two free models; after that the
  worker continues with the built-in logic and the audit trail says why.
- **Audited.** Every LLM call (agent, provider, model, prompt hash, tokens, latency, ok/fallback) is an audit-chain entry.

Without any key, everything still works with the built-in logic, and the UI labels that content "Built-in logic"
instead of "Written by AI". The screenshots in this README were taken in that mode.

## What the investigator sees

Seven items in the sidebar: **Overview · Cases · Alerts · Reports & FIU · Audit Trail · Evaluation · Demo controls**,
plus a search bar for accounts, customers and transactions.

Each case opens a workspace with the **live 15-agent pipeline** and six tabs:
**Summary · Money trail · Linked cases · Documents · STR draft · Audit**, plus the **copilot** side panel.
Keyboard: **A** approve · **D** disagree · **N** next case · **C** copilot.

| Review inbox (AI-finished cases, most urgent first) | Case summary: briefing, verified facts, risk, hypotheses |
|---|---|
| ![](docs/screenshots/cases_inbox.jpg) | ![](docs/screenshots/case_summary.jpg) |

| Money trail: who paid whom, where it went, loops, timeline | Audit chain + AI vs human share |
|---|---|
| ![](docs/screenshots/money_trail.jpg) | ![](docs/screenshots/audit_chain.jpg) |

| Copilot (answers from tools, with citations) | Disagree in one click, with suggested reasons |
|---|---|
| ![](docs/screenshots/copilot.jpg) | ![](docs/screenshots/disagree.jpg) |

Where the old pages went: Fund Flow + Network Intel → *Money trail* tab · Cross-Case → *Linked cases* tab ·
Evidence Vault → *Documents* tab · Transactions + Entity Explorer → *Search* · Risk & ML → *Evaluation › Models* ·
Fund Recovery removed (lien marking runs through I4C's CFCFRMS and bank fraud cells, not the AML/STR desk) ·
keyword "AI Assistant" page replaced by the real copilot. Old links redirect.

## Results (honest evaluation)

Every number comes from **actually running** detection, the 15 agents, the filing decision and the fact checker on
**held-out alerts** (`python run_eval.py --cases 200`, seed 42, LLM off so it is reproducible; full output in
[`backend/evaluation_results.json`](backend/evaluation_results.json)).

**Ground truth:** an alert is truly suspicious if its subject account is controlled by the synthetic criminal network.
Victims, smurfs/feeders and **legitimate look-alikes** (kirana shops collecting UPI payments, payroll runs, monthly rent
splits, cash businesses) are negatives, so that no rule can look perfect.

| Stage | Metric | Result |
|---|---|---|
| **Detection** (363 alerts) | Alert precision · criminal accounts alerted | **78.0%** · **87.4%** of 499 |
| **Filing decision** (200 investigated) | Precision / Recall / F1 | **87.2% / 79.6% / 0.832** |
| | Alerts closed with a written reason (workload removed) | **37.5%** |
| | Legitimate look-alikes wrongly filed | 27.1% of 59 |
| | ROC-AUC of the weighted risk score alone | 0.61 *(weak; the evidence-based decision does the work)* |
| **Fact checking** | Genuine reports fully verified · claims grounded · 5W1H completeness | **100.0% · 100.0% · 99.1%** |
| | Deliberately corrupted reports caught (1000 tests, 5 corruption types) | **100.0%** |

<details><summary>Per-alert-type breakdown</summary>

| Alert type | Alerts | Detection precision | Investigated | Filed | Truly suspicious | Filing correct |
|---|---|---|---|---|---|---|
| Fan In Aggregation | 60 | 72% | 36 | 24 | 19 | 81% |
| Fan Out Dispersion | 15 | 53% | 15 | 0 | 8 | 47% |
| Isolation Forest | 125 | 73% | 37 | 16 | 20 | 68% |
| Layering | 39 | 97% | 26 | 22 | 25 | 88% |
| Mule Account | 65 | 91% | 27 | 20 | 21 | 96% |
| Structuring | 22 | 95% | 22 | 22 | 21 | 95% |
| Upi Mule Chain | 20 | 60% | 20 | 17 | 12 | 75% |
| Velocity Abuse | 17 | 65% | 17 | 4 | 11 | 59% |

The five corruption types are: a number added to a sentence, an inflated value, a fabricated record ID, a claim with no evidence, and a number in free text.
</details>

### The catch: the same team wrote the data and the rules

The synthetic dataset injects the 7 typologies with chosen timings and amounts, and the detection rules were written
for the same typologies. That makes the numbers above optimistic. To measure how optimistic, `--profile shifted`
generates the **same 7 typologies with timings and amounts the rules were not tuned to** (hops hours apart instead of
minutes, deposits from ₹38,000 instead of ₹45,000, partial drains, cycles of 3–6 accounts):

```bash
python run_eval.py --profile shifted --cases 200      # output: backend/evaluation_results_shifted.json
```

The first run of this test exposed two blind spots: the layering rule only saw money leaving within 2 hours
(layering alerts fell from 37 to **1** on shifted data) and the structuring rule only saw ₹45,000–₹49,999 deposits.
Two rules were added, both based on published red flags rather than on the test data:

- **Third-party cash structuring.** Three or more *different* people deposit cash of ₹35,000–₹49,999 into one account
  within 7 days. Supervisors list third parties structuring deposits into one account, and deposits spread over
  several days, as structuring indicators (AUSTRAC banking indicators; FinCEN Ruling 2005-6). A shop depositing its own
  takings does not trigger it.
- **Layering chains.** Money forwarded hop after hop (each account passing on ≥85% within a day, at least 3 transfers
  in a row). One slow forward looks like rent or payroll; a chain of them does not. A first attempt that simply
  widened the single-hop window to 24 hours was rejected because it filed more legitimate look-alikes.

Both rules come with ledger-checked evidence (claims `C_CASH_SMURF`, `C_CHAIN`) and strong red flags, so the fact
checker verifies them like everything else.

| Metric (seed 42) | Standard data | Shifted data, before | Shifted data, now |
|---|---|---|---|
| Criminal accounts alerted | 87.4% | 68.7% | **81.1%** |
| Filing F1 | 0.832 | 0.690 | **0.779** |
| Layering alerts | 39 | 1 | **57** |
| Structuring alerts | 22 | 8 | **19** |

To avoid tuning on the test, the rules were checked on two seeds never used before (7 and 11): shifted-data F1 went
0.726 → 0.820 and 0.590 → 0.743, standard-data F1 0.692 → 0.727 and 0.819 → 0.809, and the share of legitimate
look-alikes filed did not change. Remaining weak spots: fan-out dispersion and velocity bursts are rarely filed,
and everything here is still synthetic.

The real test is a dataset nobody here
generated (below).

**Evaluate on data the system did not generate:** download the
[IBM AML dataset](https://www.kaggle.com/datasets/ealtman2019/ibm-transactions-for-anti-money-laundering-aml) (e.g. `HI-Small_Trans.csv`) and run

```bash
cd backend
python run_eval.py --ibm path/to/HI-Small_Trans.csv --max-rows 200000 --cases 200
```

---

## Run it

**Locally**

```bash
cp .env.example backend/.env        # then put your Groq key in LLM_API_KEY (optional)
cd backend && pip install -r requirements.txt && uvicorn app.main:app --reload    # http://localhost:8000/docs
cd frontend && npm install && npm run dev                                         # http://localhost:3000
```

On first start the backend creates the database, generates the dataset, and the AI worker starts investigating alerts.
Cases appear in the inbox within seconds.

**With your own model (Ollama example)**

```bash
ollama pull llama3.1
# backend/.env
LLM_PROVIDER=openai_compatible
LLM_BASE_URL=http://localhost:11434/v1
LLM_MODEL=llama3.1
```

**Docker (PostgreSQL):** `cp .env.example .env`, set `POSTGRES_PASSWORD` (and `LLM_API_KEY`), then `docker compose up --build`.

**Render:** `render.yaml` defines `sentinelgraph-agentic-backend` and `-frontend`. Set `LLM_API_KEY` in the Render
dashboard (never commit it) and update the frontend's `/api/*` rewrite to your backend URL.

**Tests:** `cd backend && python -m pytest tests -q` (60 tests). Besides the original suites (fact checker, filing
policy, approval gate, audit chain, pipeline), new tests cover: fallback without a key, schema validation and repair,
PII masking round-trip, prompt-injection fencing, the drafter not being able to change numbers, the copilot rejecting
ungrounded numbers, the auto-investigation worker, the AI-vs-human share, STR due dates and the review inbox.
Tests use a fake LLM server, so CI needs no secrets.

**Evaluation:** `python run_eval.py --cases 200` (LLM off, reproducible). Add `--llm` to let the LLM agents run
(uses your quota). An LLM-on vs LLM-off comparison has not been published yet.

## API highlights

| Endpoint | Purpose |
|---|---|
| `GET /api/automation/status` | Worker queue, LLM provider/model/budget, AI-vs-human share |
| `GET /api/automation/ai-share?case_id=` | AI vs human steps from the audit chain |
| `GET /api/investigations?review=pending&order=urgency` | Review inbox |
| `GET /api/investigations/counts/summary` | Inbox counts |
| `GET /api/investigations/{id}/briefing` | AI briefing from verified facts |
| `GET /api/investigations/{id}/disagree-suggestions` | Suggested reasons to disagree |
| `GET /api/investigations/{id}/linked` | Other cases sharing accounts |
| `POST /api/assistant/query` | Copilot (tool-calling LLM, rule-based fallback) |
| `POST /api/evidence/upload` | Upload a document; the AI reads its fields |
| `POST /api/investigations/{id}/feedback` | Approve / disagree (`AGREE` → 409 if any claim is unverified) |
| `GET /api/audit/verify/{case_id}` | Re-verify the SHA-256 hash chain |

## Project structure

```
backend/
  app/agents/            15-agent LangGraph workflow, fact sheet, filing decision, drafter, fact checker, auditing
  app/services/          data_generator (7 patterns), monitor, triage, llm_client (Groq/custom), llm (agent prompts),
                         automation (worker, AI share, due dates), case_ai (briefing, suggestions, documents),
                         assistant (copilot), fund_flow, network_discovery, cross_case, risk_engine, report_exporter
  alembic/versions/      migrations (0004 = AI-first upgrade)
  tests/                 60 tests
frontend/src/
  pages/                 Dashboard (Overview), CasesPage, CaseWorkspacePage, AlertsPage, SearchPage, ReportsPage,
                         AuditLogPage, EvaluationPage, AdminPage (Demo controls), LoginPage
  components/case/       AgentPipeline, SummaryTab, MoneyTrailTab, CaseTabs, CopilotPanel, DisagreeModal
docs/screenshots/        images in this README
```

---

## Security

| Control | How |
|---|---|
| Tamper-evident audit | Every agent step and analyst decision is SHA-256 hash-chained; `GET /api/audit/verify/{case_id}` recomputes the chain. |
| No unverified filings | Approval of an STR is refused (HTTP 409) unless every claim in the report re-checks against the ledger. |
| Admin token | Set `ADMIN_TOKEN` on the server and replacing the dataset or running an evaluation requires the `X-Admin-Token` header (constant-time comparison). Analysts' read and review actions are unaffected. Enter the token on **Demo controls**; it is kept only for that browser tab. |
| CORS | `ALLOWED_ORIGINS` (comma-separated). A wildcard origin is never combined with credentials. |
| HTTP headers | `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, and HSTS over HTTPS. |
| Secrets | The LLM key and admin token come from environment variables only; nothing secret is committed. |
| Customer data and the LLM | PII is masked before reaching an external LLM; untrusted text is fenced against prompt injection; every LLM call is audited. |

To lock down a deployment: in the backend service's environment, set `ADMIN_TOKEN` to a long random value and `ALLOWED_ORIGINS` to the frontend's URL.

## Limitations (stated plainly)

- **Synthetic data.** Labels come from our own generator, look-alikes included. The IBM loader exists to test on external data, but its results have not yet been published here.
- **Thresholds are hand-set from typologies,** not learned. The weighted risk score separates poorly on its own (ROC-AUC 0.56) and is only used for tiering.
- **Weak spots in the numbers above:** fan-out dispersal looks like payroll (0 of 8 filed); about 31% of legitimate look-alikes are still filed.
- **PEP/sanctions screening is mocked.** There is no real watchlist feed.
- **Single-institution view.** Mule networks span banks; cross-bank sharing (as in RBI's DPIP / MuleHunter) is out of scope.
- **Not real-time.** It does not stop the first fraudulent payment. It speeds up the investigation afterwards.
- **Not legal advice.** Draft STRs need Principal Officer review, which the app enforces.
- **LLM quality depends on the model you plug in.** Wording, plans and hypotheses vary by model; numbers cannot,
  because the fact checker and grounding checks reject them. On Groq's free tier the daily budget covers roughly the
  first 15–20 cases per day with the LLM; the rest use the built-in logic.
- **The 90/10 figure counts recorded steps, not hours.** It shows how much of the recorded work the AI did,
  not how long a human spends reading a case.
- **Two-person rule is shown, not enforced.** The UI distinguishes analyst approval from Principal Officer sign-off,
  but the API does not yet require two different people.
- **OCR** for image uploads needs Tesseract on the server; without it only PDFs and text files are read.

## What changed in this edition

- **AI-first workflow:** background auto-investigation of every triaged alert; AI briefing, copilot, document reading,
  disagree suggestions and STR due dates. The investigator's job is to review.
- **One LLM layer** for Groq or any OpenAI-compatible custom model, with schema validation, fallback, PII masking,
  prompt-injection fencing, token budget and per-call audit entries.
- **Measured AI-vs-human share** from the audit chain.
- **New Susheva Bank UI:** navy and teal banking design, 17 menu items trimmed to 7, case workspace with tabs,
  charts on the Overview, mobile layout.
- **Unchanged on purpose:** dataset generator and its 7 patterns, the 15 agents and their order, detection,
  filing policy, fact checker, audit chain and evaluation method.

## What changed in v2

The first version reported "100% recall / ROC-AUC 0.99", but its evaluator sampled scores *from the ground-truth labels*, and its behaviour agent returned
fixed z-scores per alert type. v2 replaced both with real computation and added the fact checker, the filing decision, India-specific rules,
legitimate look-alikes, a hash-chained audit log, Alembic migrations and PostgreSQL support. It also stopped the UI from silently showing mock data or faking a successful sign-off.

## License

MIT. A personal project. All data is synthetic; any resemblance to real people is coincidental.
