# LabWatch architecture

LabWatch is a single service that runs on one persistent **Fly.io Sprite**. It serves a dependency-free single-page frontend, a Node.js API, a deterministic laboratory simulator, a curated retrieval index and a tool-using language-model supervisor. Provider credentials never enter the Sprite; Box and model calls pass through the **Fly.io Sprites connector gateway**.

```mermaid
flowchart TB
    subgraph Browser["Learner browser (desktop / mobile)"]
        UI["Control room · Knowledge studio · Quiz · Reports · Evidence dashboard"]
    end

    subgraph Sprite["Fly.io Sprite — LabWatch service (1 CPU / 1 GB, auto-sleep)"]
        API["Node.js HTTP server<br/>static assets + JSON API"]
        DB[("SQLite<br/>sessions, messages, actions, evidence, learners, usage")]
        SIM["Deterministic simulator<br/>3 scenarios × 3 learner modes"]
        GATE["Independent safety engine<br/>holds, release gates, penalties, audit log"]
        RET["Hybrid retrieval<br/>BM25 + hashed concept vectors + section rerank"]
        LIB[("Curated library<br/>66 documents · 11 disciplines")]
        AGENT["Supervisor agent<br/>tool loop, evidence prefetch, citation checks, offline fallback"]
        ROUTER["Model router<br/>ordered free-tier routes + cooldown + daily call cap"]
        BOXCLIENT["Box vault client<br/>strictly scoped to LabWatch Teaching Vault"]
    end

    subgraph Gateway["Fly.io Sprites connector gateway — credentials held by Fly.io"]
        GW["sprite.internal/v1/gateway"]
    end

    subgraph External["External providers"]
        BOX[("Box<br/>LabWatch Teaching Vault")]
        LLM["OpenRouter / Groq<br/>OpenAI-compatible model APIs"]
    end

    UI -->|HTTPS JSON| API
    API --> DB
    API --> SIM
    SIM --> GATE
    SIM --> BOXCLIENT
    API --> AGENT
    AGENT --> RET
    RET --> LIB
    AGENT --> ROUTER
    AGENT --> BOXCLIENT
    ROUTER --> GW
    BOXCLIENT --> GW
    GW -->|OAuth token attached by gateway| BOX
    GW -->|API key attached by gateway| LLM
```

## Components

### 1. Browser application (`public/`)

- Vanilla ES modules, HTML and CSS — no build step, no external runtime dependencies, no third-party scripts or fonts.
- Five hash-routed views:
  - **Home** — product framing, three scenario cards with three modes, coverage stats and quick-start.
  - **Control room** — sample queue, specimen evidence, analyzer panels, Levey–Jennings chart, QC tables, incident timeline, supervisor chat, evidence log and action console. Desktop three-column layout; mobile stacks.
  - **Knowledge studio** — open-ended chat across all 11 disciplines, beginner/advanced depth switch, library browser, source cards and formative quiz.
  - **Competency** — learner profile, adaptive recommendation, shift history and the full deterministic report.
  - **Evidence & connectors** — live Box vault listing, connector health, evidence/action log and the trust-boundary diagram.
- Markdown is rendered after escaping all input; the Markdown renderer supports only a safe subset (headings, lists, tables, emphasis, `http(s)` links, code blocks, `[S#]` citation buttons). Raw HTML can never execute.
- Accessibility: semantic landmarks, skip link, keyboard-operable actions and dialogs, visible focus rings, ARIA labels, `prefers-reduced-motion`, and responsive breakpoints down to narrow mobile screens.

### 2. HTTP API (`server.js`)

- Node.js built-in `http` server. No Express or other framework dependency.
- Serves static files and JSON endpoints; enforces a 1 MB JSON body limit, input validation, security headers and a strict Content-Security-Policy.
- Session-scoped API:
  - `POST /api/sessions`, `GET /api/sessions/:id`, `POST /api/sessions/:id/action`, `POST /api/sessions/:id/chat`
  - `GET /api/sessions/:id/report`, `GET /api/sessions/:id/report.md`, `POST /api/sessions/:id/archive-report`
  - `GET /api/vault`, `GET /api/vault/document`, `GET /api/status`, `GET /api/health`
  - `GET /api/library`, `GET /api/library/search`, `GET /api/library/doc/:id`
  - `POST /api/quiz/start`, `POST /api/quiz/answer`, `GET /api/profile`
- Server-side `sessionView()` strips the internal scenario required-order and item point values before sending state to the browser, so the assessment mode does not expose the answer key in the payload.
- Only a random, unguessable session ID is used as a bearer capability for a training session. There is no user authentication and no sensitive data; see [SECURITY.md](SECURITY.md).

### 3. Deterministic simulator and safety engine (`src/simulator.js`)

- Three scenarios:
  - **A — The Rejected Run**: rejected 1-3s IQC run, urgent CBC waiting, expired open-vial L2 control root cause, fresh-control recovery, release review.
  - **B — The Wrong Wristband**: intake MRN/DOB mismatch, hold, quarantine, discrepancy documentation, collector contact, verified recollection, release from the verified specimen only.
  - **C — The Critical That Wasn’t**: critical K+ 6.9 with HIL 3+, delta check, hemolysis interference review, provider communication, recollection, K+ 4.3 (HIL 0) verified release.
- A scenario is a state machine. Every action is validated in code. **The model cannot execute actions, change a gate or release a result.** The learner's click is the only way to apply an action, and an unsafe action is refused and recorded.
- State tracks: alerts, analyzer status, QC data/history, specimen evidence, hold/quarantine status, preconditions/gates, points, penalties, safety flags, completed steps, simulated clock and timeline.
- Each action carries a deterministic feedback string, point value, penalty and competency dimension. A blocked unsafe attempt is still a safety event in the report.
- **Scoring:** 100 available points across required actions; penalties for unsafe shortcuts and erroneous documentation. Three modes change coaching/visibility, not safety rules:
  - guided: deterministic coach suggests the next required step and explains why;
  - independent: no coach or step hints; supervisor chat available;
  - assessment: no coach, no `propose_action` tool, no live score; formal report at handover.
- **Reports** are generated deterministically from applied attempts, evidence rows, safety flags and gates — never from a model. Reports include competency percentages, strengths, gaps, SBAR handover, evidence used, released simulated result, decision log, timeline, next steps and a disclaimer.

### 4. Independent safety engine

The safety logic is deliberately separate from the LLM:

| Scenario | Hard release block |
|---|---|
| A | Release requires QC review, Box procedure, hold, requester communication, fresh-control recovery, documented root cause/corrective action. Override, running without release, repeating the same failing control, or releasing early are blocked and penalized. |
| B | Release requires identifier comparison, procedure, hold, quarantine, discrepancy record, collector contact, recollection request and verified new specimen. Relabelling, ignoring the mismatch and releasing the original tube are blocked. |
| C | Release of the recollected result requires result/HIL review, procedure, delta check, specimen inspection, hold, provider communication, verified non-hemolyzed repeat and documented resolution. Releasing/calling the initial K+ 6.9, ignoring HIL, or repeating the same hemolyzed tube are blocked or rejected. |

The agent's `propose_action` tool calls the same next-action sequence as the coach and rejects non-required shortcuts or out-of-sequence actions. That validation is about recommendation quality; actual action safety is enforced again when the learner clicks.

### 5. Curated knowledge library and hybrid retrieval (`src/library.js`, `src/retrieval.js`)

- 66 original structured teaching documents across 11 disciplines (6 each), versioned JSON, 200 citation links (154 unique URLs).
- Retrieval is local and deterministic:
  1. tokenization + light stemming + stopword removal;
  2. BM25 over document text;
  3. a 512-dimension **hashed concept vector** built from unigrams, bigrams and a curated synonym/concept expansion map, weighted by corpus IDF;
  4. field boosts for title/tags/key points;
  5. section-level coverage reranking.
- No neural embedding API, no model download, no external vector database. The UI and docs explicitly call this “hybrid BM25 + hashed concept vector + section rerank”, not a transformer embedding.
- Every returned result carries doc ID, version, section heading, excerpt, score breakdown, discipline and citations.
- At turn time, the agent prefetches the top 3 library documents for the question. If retrieval finds no support, the model is instructed to say so rather than guess.
- “Knowledge” depth (auto/beginner/advanced) is passed to the model's system prompt; it is not a different model.

### 6. Supervisor agent (`src/agent.js`)

- Model loop with a strict system prompt and tool definitions via OpenAI-compatible function calling.
- Tools:
  - `search_knowledge`, `get_knowledge_document`
  - `retrieve_box_procedure` (real Box, full text, filename/version/source ID, gate)
  - `get_simulator_state`, `get_shift_summary`
  - `propose_action` (validated against the deterministic next safe action; absent in assessment)
  - in the knowledge studio: `search_box`
- **Evidence prefetch:** before the first model call, the server automatically retrieves the scenario's required Box procedure and/or top library sources. This keeps answers grounded, keeps the tool-use loop within free-tier quotas and lets the app show real evidence even when the model decides not to call a tool. When the required procedure is fetched, the evidence gate is satisfied and the retrieval is logged. Model-driven tools remain available for follow-up retrieval/state checks.
- **Tool loop:** up to 3 model/tool iterations, then a final tool-free answer call if needed. Tool arguments are parsed defensively; errors are returned to the model as tool results, never thrown to the browser as raw errors.
- **Citation validation:** the final answer is scanned for `[S#]` references (full-width brackets and citation lists are normalized). References not present in the evidence registry are removed with a warning; if a substantive answer has no citations but evidence exists, an “Evidence consulted” line is appended.
- **Offline grounded fallback:** if all model routes are unavailable, over budget or return malformed/empty content, the agent returns a clearly labelled **“Offline grounded fallback — not an AI-generated response”** (or “Offline knowledge mode”) built from the evidence already retrieved. It never pretends to be AI conversation.
- **Assessment integrity:** in assessment mode the `propose_action` tool is removed, the model is told not to name the next correct action/root cause, and offline fallback omits the next-step hint. The learner can still ask general educational questions.

### 7. Model router (`src/model-router.js`)

Ordered OpenAI-compatible routes via Sprites connectors:

| Priority | Route | Model | License / terms | Cost (verified at build) |
|---|---|---|---|---|
| 1 | Groq (`labwatch-groq`) | `openai/gpt-oss-20b` | OpenAI gpt-oss, Apache 2.0 | Free tier, $0: 10 RPM / 100 RPD / 8K TPM / 200K TPD for this model at time of build |
| 2 | Groq (`labwatch-groq`) | `openai/gpt-oss-120b` | Apache 2.0 | Free tier, $0; separate model quota |
| 3 | OpenRouter (`labwatch-openrouter`) | `nvidia/nemotron-3.5-lightning:free` | OpenMDW 1.1 (NVIDIA; commercial use permitted) | Free variant, $0: 20 RPM / 50 RPD account-level without $10 purchased credits |
| 4 | Offline grounded fallback | — | — | $0 |

- The app enforces an additional **global daily budget of 180 model calls** (UTC day) and a **24-message per-conversation limit**, then falls back to offline grounded mode. This prevents surprise usage on free tiers.
- Rate-limit/HTTP errors put a route into cooldown and try the next. Each route has its own free-tier quota, so primary + fallbacks are used as a waterfall rather than one paid model.
- Provider API keys are stored only in Fly.io org connectors. The Sprite sends requests to `http://sprite.internal/v1/gateway/...` without an `Authorization` header.
- Free tiers are appropriate for this Hack-mas demonstration but are **not a production SLA**. For commercial scale, attach a paid Groq Developer plan / OpenRouter credits or another licensed provider via the same connector mechanism; no code change to the safety model is needed.
- DeepSeek Harness coding subscription is not used for public app inference.

### 8. Box integration (`src/box.js`)

- Dedicated Box folder **LabWatch Teaching Vault** contains nine original teaching files (procedures, checklists, simulated QC record, SBAR template, index).
- Access flow:
  - Fly.io Box connector (OAuth, `root_readwrite` provider scope) stores the Box token encrypted in the organization.
  - Connector access policy is restricted: `name_prefix: labwatch`, allowed endpoints only `/2.0/folders`, `/2.0/folders/*`, `/2.0/files/*`, `/upload/files/*`. No allow-all. No Box Sign endpoints. App code never calls delete.
  - At runtime the server discovers the gateway from `sprite.internal/v1/gateway/list`; only inside the Sprite.
- Golden path in a scenario:
  1. learner asks/acts; agent prefetch or `retrieve_box_procedure` calls Box;
  2. server lists the vault folder, downloads the required file text through the gateway;
  3. filename, document code, version and backend are shown in the evidence log and under the chat answer;
  4. the procedure gate is set only for the required code, and the evidence row is persisted with backend `box` and status `verified`;
  5. the answer cites `[S1]` and names the file/version.
- **Seed/update:** `scripts/seed-box.js` creates the folder if absent, uploads new files, and uploads a new Box file version if local content changed. It was run from inside the Sprite; output is in [EVALUATION.md](EVALUATION.md).
- **Archive (optional write):** a completed report can be uploaded as Markdown to the vault's `Shift Reports — Synthetic` subfolder. The report write is logged as evidence. If Box fails, the API returns a truthful error.
- **Failure handling:** if the gateway/Box is unavailable, vault reads fall back to the bundled local teaching mirror, every affected evidence row is marked `local-mirror`/`fallback`, the model is told to say so, and the UI shows a warning. Nothing is ever labeled Box-verified unless it really came from Box.

## Data model (SQLite)

| Table | Purpose |
|---|---|
| `sessions` | id, mode, scenario, variant, learner name, status, state JSON, score, report JSON, timestamps, duration |
| `messages` | chat messages, role, content, sources JSON, tool-trace JSON, engine/model metadata |
| `actions` | applied/blocked simulator actions, payload, result, penalty, feedback, state before/after |
| `evidence` | evidence source rows: kind, ref, title, version, backend, status, detail JSON |
| `learners` | normalized learner key, display name, aggregate profile JSON (competencies, attempts, adaptive recommendation) |
| `quiz_attempts` | formative quiz attempts and answers |
| `ai_usage` | UTC-day counters: calls, failures, input/output tokens |
| `model_audit` | per-call audit rows: provider route, model, ok/failure, latency, tokens, tool-call count, error |

The DB file lives at `/home/sprite/labwatch/data/labwatch.sqlite` on the Sprite's persistent disk. It is excluded from Git.

## Request flows

### Scenario action

1. Browser `POST /api/sessions/:id/action {actionId, payload}`.
2. Server loads the session, calls `applyAction()` with Box service for evidence actions.
3. Simulator deep-clones state, validates gates/preconditions, blocks unsafe actions, updates timeline and score.
4. Evidence returned by the action is inserted into `evidence`; the action record is inserted; state/score are saved.
5. If `phase=completed`, server builds the deterministic report, saves it, updates the learner profile and returns the report.
6. Browser shows feedback toast and refreshes the whole control-room state, including coach, action palette, alerts, evidence and report tab.

### Knowledge chat

1. Browser `POST /api/sessions/:id/chat {message, level}`.
2. Server checks the 24-message conversation limit.
3. Agent prefetches top 3 library docs (or the required Box procedure in a scenario), then builds the model prompt.
4. Model router calls the first non-cooling route through the connector gateway; tools are executed as needed.
5. Citations are normalized/validated; offline fallback is used if needed.
6. User and assistant messages persist; UI renders the answer, evidence cards, engine badge and tool trace.

### Connector outage

- Model route 429/5xx/401 → cooldown and try next route; all fail → labelled offline grounded fallback.
- Box failure → local mirror with explicit non-Box-verified labels in source cards, evidence log, report gaps and the UI.
- Connector gateway unreachable → app still works locally with the local mirror and offline fallback; `/api/status` reports exactly why.

## Deployment topology

- One Sprite `labwatch` in the personal Fly.io organization, 1 max CPU, 1 GB RAM, 10 GB disk, 2-minute idle timeout, public URL `https://labwatch-caqrw.sprites.app`.
- Registered service `http` runs `node server.js` from `/home/sprite/labwatch` with `PORT=8080`, `LABWATCH_RUNTIME=sprite`, `LABWATCH_DATA_DIR=/home/sprite/labwatch/data`.
- Connectors attached with name-prefix policy `labwatch`: Box, `labwatch-groq`, `labwatch-openrouter`.
- No secrets in the Sprite environment. The repository contains no credentials.
- Seed Box once after deploy: `LABWATCH_RUNTIME=sprite node scripts/seed-box.js`.

## Design choices and trade-offs

- **Zero npm runtime dependencies** — simpler, smaller attack surface, fast cold start, no supply-chain risk in the Sprite. CLI/tests use only Node built-ins.
- **Hash-based local retrieval rather than a neural embedding API** — no extra provider, key, cost or latency; measures well on gold-doc retrieval (see evaluation) but is lexical/concept-based and can miss pure paraphrase or out-of-library topics. The assistant is instructed to admit this gap.
- **Prefetch + optional tools** — balances true tool-calling (state inspection, action validation, further retrieval) with free-tier call budgets. The tool trace distinguishes automatic prefetch from model-initiated calls.
- **One public Sprite, no login** — appropriate for a synthetic-data, low-stakes educational demo. It is not a multi-tenant clinical system and must not be used with PHI.
- **No paid plan or card was added.** The Fly.io Free plan includes $1 of welcome credit (expiring after 7 days) and the app stays within free-tier model routes; see README and final report for cost caveats.
