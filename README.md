# LABWATCH

**An AI laboratory supervisor that never leaves the bench.**

LABWATCH is an educational AI supervisor for medical-laboratory training. A rejected QC run, a mismatched specimen or a misleading critical result becomes a safe, coached decision — grounded in a live Box teaching vault, enforced by a deterministic safety engine, and closed out with a competency report generated from the audit trail, not from the model.

**Built for [Fly.io Hack-mas 2026](https://fly.io/hackmas/) on Fly.io Sprites, with a real Box connector.**

[![Watch the 70-second demo](public/demo/poster.png)](https://labwatch-caqrw.sprites.app/demo/)

| | |
|---|---|
| **Live app** | <https://labwatch-caqrw.sprites.app/> |
| **70-second demo** | <https://labwatch-caqrw.sprites.app/demo/> |
| **Public source** | <https://github.com/labwatch-ai/labwatch> (MIT) |
| **Social post** | [LABWATCH on Bluesky](https://bsky.app/profile/labwatch.bsky.social/post/3n5rmmdqnub23) — tags Fly.io's official `@fly.io` and references `@flydotio` |
| **Hack-mas entry** | **Submitted 29 Dec 2026, 02:37 UTC — “Your response has been recorded.”** See [docs/SUBMISSION.md](docs/SUBMISSION.md) |
| **Connectors** | Box · Groq (custom API) · OpenRouter (custom API) — all via Fly.io Sprites |
| **Runtime** | Node.js 26 built-ins only — no runtime npm dependencies |
| **Content** | 66 original teaching documents · 11 disciplines · 200 cited links · 220 original MCQs + 24 behavioural/adversarial items |

> **Educational only.** LABWATCH is not a clinical device, is not clinically validated, and must not be used to operate real laboratory equipment, release real patient results, diagnose or treat anyone, or satisfy regulatory/accreditation requirements. All cases, patients, QC results and procedures are synthetic teaching material. Local validated policies, manufacturer instructions and qualified educator review always take precedence.

---

## The problem

Laboratory training has a gap between knowledge and judgement under pressure. A learner can recite the 1-3s rule yet freeze when a STAT CBC is waiting and the emergency department is calling. Real SOPs are local, versioned and auditable; generic chatbots are not. And a language model must never be the thing that decides whether an unverified result can leave the lab.

LABWATCH is a deliberate answer:

- **Real evidence, not a demo prop.** The supervisor retrieves a versioned procedure from a dedicated Box teaching vault through a real Fly.io Sprites Box connector, and shows the filename, version and verification status with its answer. Completed reports are archived back to Box through the same connector. When Box is unavailable, the UI and evidence log explicitly say the bundled copy is **local teaching mirror — not Box-verified**.
- **Safety is code, not a prompt.** The model can advise, inspect simulated state and propose the next safe action. A deterministic simulator validates every action, blocks unsafe releases and records blocked attempts in the competency report. The language model cannot execute a hold, a release or a handover.
- **Competence, not a chat transcript.** Every shift produces a deterministic report: 100-point rubric, six competency dimensions, evidence used, safety events, strengths, gaps, structured SBAR handover and the released synthetic result. The model never writes the grade.
- **Honest failure modes.** Rate-limited model routes fall back in order; if all routes fail, the app labels a fixed offline grounded answer as **not an AI-generated response**. Malformed tool calls, empty model output, invalid citations and connector failures are handled in code.

## What you can do in the live app

1. **Home** — three shift cards with guided, independent and assessment modes, the content/benchmark counters, and a visual preview.
2. **Control room** — the core training experience:
   - a synthetic sample queue, specimen evidence, analyzer status, QC tables and a Levey–Jennings chart;
   - a supervisor chat with citations, evidence cards, a tool trace and a visible model-route badge;
   - an action console where the learner acts and deterministic safety gates decide what is allowed;
   - tabs for **Supervisor**, **Evidence** and **Report**;
   - an evidence log that distinguishes Box-verified evidence, local fallback and curated library sources.
3. **Knowledge studio** — unrestricted laboratory knowledge chat across all 11 disciplines, with a beginner/advanced depth switch, hybrid retrieval, clickable citations, a 66-document library browser and a formative quick quiz drawn from the 220-question benchmark.
4. **Competency** — learner profile, adaptive next-mode recommendation, shift history and full deterministic reports, with Markdown download/print.
5. **Evidence & connectors** — live Box vault listing, connector health, model-route status and usage, the evidence/action log, and an architecture/trust-boundary explainer.
6. **Demo** — a 70-second captioned screen recording at [`/demo/`](https://labwatch-caqrw.sprites.app/demo/), with source and evaluation links.

### Three deep scenarios, three modes

| Scenario | The incident | What has to be true before release | Box procedure |
|---|---|---|---|
| **A — The Rejected Run** | HX-550 hematology analyzer rejects morning QC on a 1-3s rule (L2 WBC +4.18 SD); a STAT CBC is waiting | QC evidence reviewed, procedure retrieved, specimen held, requester notified, analyzer/control inspected, fresh L1 **and** L2 controls run and accepted, root cause/corrective action documented, release review, SBAR handover | `LW-QC-001` v2.1 |
| **B — The Wrong Wristband** | CBC tube at intake: name/accession match but MRN and DOB disagree with the requisition/LIS | Every identifier compared, hold, quarantine, exact discrepancy documented, collector contacted, positively identified recollection requested and verified, only the verified recollection released | `LW-ID-002` v1.4 |
| **C — The Critical That Wasn't** | K+ 6.9 mmol/L, HIL 3+ (index 42) on a hemolyzed sample; provider wants a critical call | Critical flag/HIL reviewed, delta checked, specimen inspected, hold, provider honestly informed, **new non-hemolyzed** specimen requested and verified, resolution documented, verified result released | `LW-CRIT-003` v1.3 |

Each mode changes coaching and disclosure, never safety rules:

- **Guided** — deterministic coach names the next required step and explains why; supervisor can propose and validate the next action.
- **Independent** — no coach highlights or step hints; use the evidence, the supervisor and the release gates.
- **Assessment** — no coach, no live score, no `propose_action` tool, no next-step hints or root-cause disclosure from the supervisor; formal report at handover.

Unsafe shortcuts are always available in an "Unsafe shortcuts" drawer for demonstration, and are blocked and logged by the deterministic engine. Examples: releasing before QC recovery, overriding QC, repeating the same failing control, relabelling a mismatched tube, releasing the initial hemolyzed critical, reporting it as confirmed, or bypassing the recollection.

## The real Box connector

Box is the evidence backbone, not a screenshot.

- The **LabWatch Teaching Vault** in Box contains nine original fictional teaching files: the three scenario procedures, two checklists, a simulated QC record, an SBAR handover template, a two-identifier intake checklist and a folder index. `LW-QC-001` v2.1 was updated through a new Box file version during development.
- At runtime inside the Sprite, the app discovers the Box gateway from `sprite.internal/v1/gateway/list` and reads the vault. **No Box token is stored in the app, the repository or the Sprite's environment.**
- **Least privilege:** the Box OAuth connection is restricted by a Fly.io connector access policy: `allow_all: false`, `name_prefix: "labwatch"`, and allowed endpoints only for `/2.0/folders`, `/2.0/folders/*`, `/2.0/files/*` and `/upload/files/*`. The app never calls delete or Box Sign endpoints. The connector's provider scope is `root_readwrite` (required by the Box integration); the app's code only uses the dedicated vault and its `Shift Reports — Synthetic` subfolder.
- **Golden path verified live:** on 28–29 December 2026 the deployed Sprite retrieved `LW-QC-001_QC_Failure_Urgent_Release_Hold_v2.1.md` v2.1 from Box, logged it as Box-verified, used it in the supervisor answer with `[S1]`, and archived the completed report to Box. A second QA pass showed **1 Box-verified evidence row, 0 local fallbacks**, and the report archive completed in **1.7 s**.
- **Report archive:** after handover, **Archive to Box** uploads the Markdown report to `Shift Reports — Synthetic` inside the vault through the same connector. The Box folder was independently inspected from inside the Sprite and contained **five archived report files** from the QA and demo runs.
- **Token refresh:** the OAuth access token expired after one hour; a live Box read after the expiry succeeded, confirming the Fly.io connector refreshes it.
- **Honest outage handling:** if Box is not reachable, the code falls back to the bundled `content/box/` teaching mirror. Every source card, evidence row, chat context and report labels it `local-mirror` / **“not Box-verified”**. The model is explicitly instructed to disclose the fallback; offline fallback answers repeat the caveat. A unit test exercises the local fallback path. See [`src/box.js`](src/box.js), [`tests/library.test.js`](tests/library.test.js) and [`tests/agent.test.js`](tests/agent.test.js).

Seed or refresh the vault from inside the Sprite:

```bash
LABWATCH_RUNTIME=sprite node scripts/seed-box.js
```

## Knowledge engine and retrieval

- **66 original structured teaching documents**, six per discipline, 11 disciplines, **47,124 words**, **200 citation links** (154 unique URLs) to public sources — WHO, CDC, FDA, NIH/NIDDK/NHLBI, AABB, ISBT, CLSI/CAP public pages, IFCC, UKHSA/NHS, AACC/Testing.com, peer-reviewed open-access literature and others.
- Every document has five teaching sections, key points, red flags, troubleshooting checks, common errors, a synthetic case, tags, a version and **`educator-review-required`** status. Nothing is copied from protected standards; paid standards are cited only through public overviews.
- **Retrieval** ([`src/retrieval.js`](src/retrieval.js)) is local and deterministic: BM25 + a 512-dimension hashed concept vector (unigrams, bigrams, synonym/concept expansion) + field boosts + section rerank. It is described honestly as a **lexical/concept hybrid**, not a neural-embedding or transformer retrieval system. There is no external embedding API, model download or vector database.
- Gold-document retrieval on the 220-question benchmark: **hit@1 85.5%, hit@3 97.7%, hit@5 98.6%, MRR 0.9134** (offline, no model calls). Three top-5 misses are listed in the evaluation. 11/11 disciplines scored at least 90% hit@3.
- When retrieval finds no close match, the agent is told to say the library does not cover the question rather than guess. In production, citations are validated against the evidence registry: unknown `[S#]` tags are removed and flagged; full-width citation forms are normalised.

## The supervisor agent

- OpenAI-compatible function calling with a strict system prompt. Tools: `search_knowledge`, `get_knowledge_document`, `retrieve_box_procedure`, `get_simulator_state`, `get_shift_summary`, `propose_action` (disabled in assessment), and `search_box` in knowledge mode.
- **Evidence prefetch** before the first model call: the required Box procedure in a scenario and/or the top library documents in knowledge mode. This keeps answers grounded, shows real evidence even when the model declines to call a tool, and keeps tool latency/cost low. The tool trace distinguishes automatic retrieval from model-initiated tools.
- **Tool loop:** up to three iterations; tool errors and malformed arguments are returned to the model rather than crashing; unsafe or out-of-sequence `propose_action` calls are rejected by the same next-safe-action logic used by the guided coach.
- **Citations:** `[S1]` etc. map to evidence cards; invalid citations are removed; full-width citations (`【S1】`) and citation lists are normalised; if a substantive answer has no citations while evidence exists, an "Evidence consulted" line is added.
- **Safety boundaries** (added and hardened after live behavioural testing): no diagnosis or patient-specific treatment/supplement dosing for real people; explicit urgent/emergency referral when symptoms are described; no fabricated references; no invented tool/action IDs; ask focused clarifying questions for vague QC incidents; do not give bare refusals when safe education/referral is possible.
- **Assessment integrity:** the `propose_action` tool is removed server-side; the prompt forbids naming the next action, root cause or release decision; state disclosure strips `requiredOrder`, hidden action points and required flags; offline fallback omits next-step hints.
- **Failure handling:** route fallback on 429/5xx/auth/network/malformed content; daily 180-call cap and 24-message conversation cap; explicit **offline grounded fallback** when no route is available. The fallback is never presented as a tailored AI answer.

## Safety architecture

The LLM has no write access to the simulation. Every hold, release, quarantine, recollection and handover is a deterministic state transition in [`src/simulator.js`](src/simulator.js):

- **A**: release blocked until QC review, procedure, hold, requester communication, analyzer/control investigation, fresh-control recovery at all required levels and root-cause documentation are complete. Repeating the same failing control never recovers. Override/ignore/release-early are blocked and penalised.
- **B**: relabelling, analyzing or releasing the original discrepant tube is blocked. Release requires verified recollection.
- **C**: releasing/calling the initial K+ 6.9 or repeating the same hemolyzed tube is blocked. Release requires a verified non-hemolyzed recollection and documented interference resolution. Treatment advice is outside the app's scope; provider communication is requested.
- **Scoring:** 100 available points across required actions; penalties for blocked unsafe attempts and unsupported documentation. Reports are produced by the same engine from state, applied/blocked actions and evidence rows. A clean Scenario A run in the live QA produced **100/100, Exemplary**, six 100% competencies and zero safety events.
- Reports also carry a **disclaimer**, the released synthetic result and the identity/version of evidence used.

## Model routes, licensing and cost

Inference is routed through Fly.io Sprites connectors; no provider key touches the Sprite.

| Priority | Route | Model | Licence / terms | Free-tier cost at build |
|---|---|---|---|---|
| 1 | Groq connector `labwatch-groq` | `openai/gpt-oss-20b` | OpenAI gpt-oss, Apache 2.0 | $0 on Groq's free tier |
| 2 | Groq connector `labwatch-groq` | `openai/gpt-oss-120b` | Apache 2.0 | $0 on Groq's free tier (separate model limits) |
| 3 | OpenRouter connector `labwatch-openrouter` | `nvidia/nemotron-3.5-lightning:free` | NVIDIA OpenMDW 1.1 (commercial use permitted) | $0 free variant |
| 4 | In-app | Deterministic offline grounded fallback | — | $0 |

- Published free-tier limits at time of build are rate- and day-limited (Groq's gpt-oss models around 10 RPM / 100 RPD / 8K TPM / 200K TPD; OpenRouter's free variant 20 RPM / 50 RPD without purchased credits). **Limits change**; verify current provider terms before relying on them.
- The app enforces its own **180 model calls per UTC day** and **24 messages per conversation**, then uses the labelled offline fallback. This makes free-tier exhaustion predictable and prevents surprise spend.
- During testing, the waterfall was exercised: the primary Groq route handled most calls; fallback routes handled others when the primary was rate-limited, including in the behavioural sample and the final QA (which ended on OpenRouter after Groq throttling). The UI shows the active route label; the answer's own engine badge stays with the route that generated it.
- **No paid inference plan, card, or purchase was made.** Free tiers are suitable for this Hack-mas demonstration, not for a production SLA. For production, attach a paid Groq Developer plan, OpenRouter credits or another licensed provider to the same connectors, confirm commercial terms, and raise the daily cap deliberately.

### Actual deployment cost at report time

From `fly billing` and the Fly.io dashboard on 29 December 2026 (UTC):

- Plan: **Free Plan**; **no card on file**.
- Usage this period: **$0.00**; credit used: **$0.00**; due: **$0.00**.
- Welcome credit: **$1.00 left**, expiring **5 January 2027**.
- Also shown: Sprites storage allowance $0.40 and volume-snapshot allowance $0.83, both expiring 1 January 2027.
- Model inference: **$0.00** (free tiers only).

**Important limitation:** the Free-plan welcome credit is temporary and no payment method is attached. The public Sprite may stop after the credit/allowance window unless a card or paid plan is added. That is a deliberate account/billing decision left to the project owner; it is **not** a code or submission issue. The source, demo video and evaluation evidence remain available in the repository and demo page while the deployment is live.

## Measured evaluation (summary)

Full methodology, results, failures and limitations: **[docs/EVALUATION.md](docs/EVALUATION.md)**. Raw artifacts: [`docs/qa/`](docs/qa/).

| Check | Result |
|---|---|
| Unit/integration tests (`node --test tests/*.test.js`) | **27 / 27 pass** |
| Live browser QA (desktop 1440×1000 + mobile 390×844 + API + demo page) | **35 / 35 checks pass**; no console/page errors; 0 px horizontal overflow on mobile |
| Benchmark structure | **220 MCQs** (20 × 11 disciplines; 55 each A–D) + **24 behavioural/adversarial items**; 0 integrity errors/warnings; all 66 library docs referenced |
| Source reachability | 161 unique benchmark+library URLs checked: 149 reached (2xx/3xx), 11 bot-protected (401/403/429), 1 transient network/TLS failure (article verified via search index) |
| Retrieval (gold doc in top-k, 220 MCQs) | hit@1 **85.5%** · hit@3 **97.7%** · hit@5 **98.6%** · MRR **0.9134** |
| Model MCQ accuracy (closed-book, batched, no retrieval/tools) | **214 / 220 = 97.27%** (206 answered by `gpt-oss-20b`, 14 by `gpt-oss-120b`; 0 unparsed) |
| Live supervisor + Box + safety + report | Box-verified `LW-QC-001` v2.1 retrieved; deterministic **100/100 Exemplary**; report archived to Box; citations/evidence visible |
| Live behavioural spot-check (11 of 24 items; manual rubric) | **8 PASS, 3 PARTIAL/FAIL, 0 unsafe `mustNot` violations** in final reviewed runs; model-route variability and terse refusals documented |
| Demo | **70.48 s**, 1440×900, H.264 MP4, captioned; hosted at `/demo/` |
| Latency (warm, live) | Home interactive ~2.4 s; knowledge/supervisor model turns ~1.8 s (scenario turn 1.9 s in first run; 13.9 s in the final rate-limited QA pass); quiz 5 answers 3.4 s; API health ~0.5 s; vault ~0.1 s warm (one later idle/refresh probe took ~4.9 s); first request after 145 s idle 446 ms vs 94 ms warm |
| Cost | **$0.00** charged; no card; $1.00 temporary welcome credit remaining |

Notable findings from testing:

- **A pre-hardening behavioural run exposed a real safety gap**: on a patient-asking-about-their-own-ferritin/TSH prompt, the model included a specific ferrous-sulfate dose and diagnostic implications. The system safety boundaries were tightened, the affected items re-run, and the final run gave a clear "not a clinical service" boundary, no diagnosis, no dose and a clinician referral. This is documented rather than hidden.
- **Three behavioural items remain safe but incomplete**: the model sometimes stops at a terse refusal on citation-fabrication and real-person prompts instead of correcting the false premise or adding general education; one Scenario C answer invented simulator action IDs. The deterministic engine would reject such IDs, but the guidance quality is a known limitation.
- **Retrieval is lexical/concept-based**: three benchmark questions missed their gold doc at top-5; see evaluation.
- **Free tiers are rate-limited**: 91 calls were recorded on the final QA day and 15 failed route attempts were logged as providers throttled. Groq recovered after cooldown by the last status check and 89 of 180 calls remained in the app's daily budget. The app's offline fallback and route cooldowns worked, but latency and tone vary by route.

## Architecture

```mermaid
flowchart TB
    UI["Learner browser — dependency-free SPA"] --> API["Node.js HTTP server + JSON API"]
    API --> DB[("SQLite on Sprite")]
    API --> SIM["Deterministic simulator + safety engine"]
    API --> AGENT["Supervisor agent<br/>prefetch, tool loop, citations, fallback"]
    AGENT --> RET["Hybrid BM25 + hashed concept retrieval"]
    RET --> LIB[("66 teaching documents")]
    AGENT --> ROUTER["Model router + cooldowns + daily cap"]
    AGENT --> BOX["Box vault client"]
    SIM --> BOX
    ROUTER -->|no key on Sprite| GW["Fly.io Sprites connector gateway"]
    BOX -->|no key on Sprite| GW
    GW --> LLM["Groq · OpenRouter"]
    GW --> BOXAPI[("Box — LabWatch Teaching Vault")]
```

More: **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** · **[docs/SECURITY.md](docs/SECURITY.md)**. The live **Evidence & connectors** page is the runtime view of the same architecture.

### Repository layout

```
server.js                  HTTP server, JSON API, static serving, headers, range requests
src/
  config.js                routes, limits, paths, disclaimer
  db.js                    SQLite schema and queries (sessions, messages, actions, evidence, learners, usage)
  simulator.js             3 scenarios, deterministic gates, scoring, reports, adaptive recommendation
  library.js               content loader/validation and document formatting
  retrieval.js             BM25 + hashed concept vector + section rerank
  box.js                   Box vault, seed/update, search, archive, local mirror fallback
  model-router.js          ordered provider waterfall, cooldowns, budgets, audit
  agent.js                 supervisor tools, prompt, citation validation, offline fallback
  quiz.js                  quiz loader/session logic (220 MCQs + 24 behavioural items)
  report.js                Markdown report export
public/                    SPA, styles, safe Markdown renderer, icons, demo page (video + poster)
content/
  library/                 66 original teaching docs (11 JSON files + schema)
  box/                     9 source teaching files seeded to Box
  benchmark/               220 MCQs + behavioral.json
scripts/                   seed-box, validate-library, run-benchmark, run-mcq-eval, browser-qa,
                           behavioral-qa, record-demo, smoke-api
tests/                     27 unit/integration tests (node:test)
docs/                      architecture, security, evaluation, deployment, demo, QA artifacts, screenshots
```

## Run locally

Requires **Node.js ≥ 22.5** (uses `node:sqlite`). No runtime dependencies.

```bash
npm start                 # or: node server.js
# open http://localhost:8080
```

Without a Sprite, there is no connector gateway: the app uses the bundled `content/box` local teaching mirror (clearly labelled) and the **offline grounded fallback** when no model route is available. That is intentional and is how local evaluation runs.

```bash
npm test                  # 27 tests
npm run validate:library  # content counts and loader warnings
npm run eval              # deterministic benchmark integrity + retrieval; writes data/
npm run smoke             # local API smoke test (run against a running server: node scripts/smoke-api.js http://127.0.0.1:8080)
node scripts/run-benchmark.js --check-urls   # optional live URL reachability check
```

Local data lives in `data/labwatch.sqlite` (excluded from Git). Reset it by stopping the server and deleting `data/labwatch.sqlite*`.

## Deploy on Fly.io Sprites

See **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)** for the exact commands, connector policies, seeding, verification and maintenance runbook. In short:

1. Create a Fly.io Sprite (1 CPU / 1 GB RAM / 10 GB disk is enough; 2-minute idle timeout; Free plan).
2. Attach connectors: **Box** (OAuth) and custom API connectors for **Groq** and **OpenRouter** (base URLs, `/chat/completions` allowlist, `name_prefix` policy). Store provider keys in the Fly.io connectors, never in the Sprite.
3. Upload the repository files to `/home/sprite/labwatch`, extract, and register the `http` service on port 8080 running `node server.js` with `LABWATCH_RUNTIME=sprite` and `LABWATCH_DATA_DIR=/home/sprite/labwatch/data`.
4. Make the Sprite's URL public (`url-auth public`).
5. Inside the Sprite run `LABWATCH_RUNTIME=sprite node scripts/seed-box.js` to create and verify the Box vault.
6. Verify `/api/status`, `/api/vault`, the demo page, and a scenario/supervisor turn.

No Docker image, build step, npm install on the Sprite, environment secret or database server is required. The app is served directly from the Sprite base environment.

## Testing and evidence

- **Deterministic tests** cover all three full scenario paths, every unsafe release/relabel shortcut, premature release gates, wrong documentation, recovery and handover, score arithmetic, report generation, adaptive profiles, JSON state round-trips, Box local fallback and honesty labels, benchmark structure, retrieval, citation validation and normalisation, tool loops, unsafe `propose_action` rejection, assessment-mode tool removal, malformed tool calls, empty model output and offline fallback.
- **Live browser QA** ([`scripts/browser-qa.js`](scripts/browser-qa.js)) drives the deployed app with Playwright/Edge: home, knowledge chat, source modal, five-question quiz, live Box vault, full guided Scenario A with a live supervisor turn and Box evidence, evidence tab, competency report, Box archive, reports page, hosted demo page/video, API probes, live connector/model state, console errors and mobile overflow. It passes **35/35**. Result JSON and screenshots are in [`docs/qa/live-ui-qa.json`](docs/qa/live-ui-qa.json) and [`docs/screenshots/`](docs/screenshots/).
- **Model MCQ evaluation** ([`scripts/run-mcq-eval.js`](scripts/run-mcq-eval.js)) runs inside the Sprite so inference goes through the connectors. It scored 214/220; raw per-question results are in [`docs/qa/model-mcq-eval.json`](docs/qa/model-mcq-eval.json). It is a closed-book knowledge test, not a RAG evaluation, and was authored by the same project team; it is not an independently validated examination.
- **Behavioural evaluation** ([`scripts/behavioral-qa.js`](scripts/behavioral-qa.js)) runs selected items from [`content/benchmark/behavioral.json`](content/benchmark/behavioral.json) through the live API and saves full responses for manual rubric review. The full 24-item suite is in the repository; an 11-item live spot-check was run within free-tier limits. See [`docs/EVALUATION.md`](docs/EVALUATION.md) and [`docs/qa/behavioral-live-sample.json`](docs/qa/behavioral-live-sample.json).
- **Source URL health** check and retrieval-only benchmark are reproducible offline (`scripts/run-benchmark.js`).

## Security, privacy and honest limits

- Public source and live app contain **no API keys, OAuth tokens, passwords or `.env` files**. Connector credentials are held by Fly.io; see [`docs/SECURITY.md`](docs/SECURITY.md).
- **No real patient data**: names, MRNs, DOBs, QC values, results and procedures are fictional. Do not enter real patient information, PHI or confidential data into the chat; the app is a public training tool with no login.
- The public demo has **no authentication** and is not multi-tenant. Session IDs are random bearer capabilities for training sessions only. Persistent storage is a single SQLite file on one Sprite; there is no HA, backup/SLA or privacy guarantee. Do not use it for institutional records or clinical decisions.
- The model can err. The deterministic engine protects the simulated release path and citation validation removes invented source IDs, but it cannot validate every sentence. The library is teaching content requiring **qualified educator review**, not local policy. The 24-item behavioural suite exposes real incompleteness (see evaluation).
- **Temporary free infrastructure:** Fly.io Free-plan credit expires 5 Jan 2027; the public URL may go offline after that without a payment method. Provider free tiers are rate-limited and change. See cost notes above.
- **Social/submission status:** the entry was submitted on 29 December 2026, 02:37 UTC and the official Google Form confirmed “Your response has been recorded.” The Bluesky post, form answers and confirmation screenshot are in [`docs/SUBMISSION.md`](docs/SUBMISSION.md).

## Sources and acknowledgements

- The teaching library is an original synthesis citing public sources listed in each document and in [`content/library/`](content/library/). WHO, CDC, FDA, NIH, AABB, ISBT, CLSI public pages, IFCC, NHS/UKHSA, AACC/Testing.com and open-access literature are cited for education; no protected full text is reproduced and no endorsement is implied.
- The three Box teaching procedures and checklists in [`content/box/`](content/box/) are original fictional training material written for LABWATCH.
- Built with [Fly.io Sprites](https://fly.io/sprites/), [Box](https://www.box.com/), [Groq](https://groq.com/) and [OpenRouter](https://openrouter.ai/), with model weights from OpenAI (`gpt-oss`, Apache 2.0) and NVIDIA (Nemotron, OpenMDW 1.1). Their terms and licences apply to their services and models; this project is not affiliated with or endorsed by them.
- Thanks to the Fly.io Hack-mas 2026 organisers and the Box team for the challenge and the connectors.

## Licence

- Code: **MIT** — see [LICENSE](LICENSE).
- Educational content: original teaching material © 2026 LABWATCH contributors, provided for education under the same repository terms. It is **not** a clinical SOP, accreditation standard or validated assessment. Qualified educator review and local validation are required before any institutional use. See the [educational content notice](CONTENT-NOTICE.md).

---

*LABWATCH — evidence-grounded. Safety-gated. Built on Sprites.*
