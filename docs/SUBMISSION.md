# Hack-mas 2026 submission record

**Status: submitted and confirmed.**

![Submission confirmation](qa/submission-confirmation.png)

| Item | Detail |
|---|---|
| Hackathon | [Fly.io Hack-mas 2026](https://fly.io/hackmas/) — build an agent on Fly.io Sprites using at least one Sprites connector |
| Official entry form | [Hackmas: submit your agent](https://docs.google.com/forms/d/e/1FAIpQLSfyfa0GMCBakU0rt54H54aFKYaVroS7R0yL96fNtbItREuRxg/viewform) |
| Submitted | **29 December 2026, 02:37:14 UTC** (28 December 2026, 22:37 Antigua; 18:37 PST) |
| Confirmation | On-screen Google Forms confirmation: **“Your response has been recorded.”** Screenshot at [`docs/qa/submission-confirmation.png`](qa/submission-confirmation.png); browser landed on the form response URL below |
| Form response URL captured after submit | `https://docs.google.com/forms/u/0/d/e/1FAIpQLSfyfa0GMCBakU0rt54H54aFKYaVroS7R0yL96fNtbItREuRxg/formResponse` |
| Deadline | Midnight PST, Friday 1 January 2027 — submitted four days early |
| Entrant | Adriel Joseph (personal Fly.io organization) |
| Fly.io Sprite | `labwatch` — 1 CPU / 1 GB RAM / 10 GB disk, idle 2 min, public URL; org slug `adriel-joseph` |

## Links submitted in the form

| Field | Link |
|---|---|
| Live app / demo | **<https://labwatch-caqrw.sprites.app/>** |
| 70-second demo | **<https://labwatch-caqrw.sprites.app/demo/>** |
| Public source (MIT) | **<https://github.com/labwatch-ai/labwatch>** |
| Social post | **<https://bsky.app/profile/labwatch.bsky.social/post/3n5rmmdqnub23>** |

## Social post (Bluesky)

A project Bluesky account was created for the Hack-mas entry:

- Handle: **[@labwatch.bsky.social](https://bsky.app/profile/labwatch.bsky.social)** (DID `did:plc:ipscel4ilskg4qtlny4gvejr`)
- Profile: display name **LABWATCH**, avatar + bio set for the project.
- Post: **<https://bsky.app/profile/labwatch.bsky.social/post/3n5rmmdqnub23>** — posted 28 Dec 2026 ~22:35 Antigua.
- The root post **tags Fly.io's official Bluesky account @fly.io** (DID `did:plc:j7herf6n4xiig2yg7fqdmkci`, resolved and included as a real mention facet) and also names **@flydotio**, Fly.io's X handle, because **no Bluesky handle `@flydotio` exists** (`flydotio.bsky.social` resolves to `HandleNotFound`; Fly.io's official Bluesky account is `@fly.io`). This is stated in the post and in the “anything else” field of the form.
- It is a three-post thread:
  1. Root: what LABWATCH is, demo link, Fly.io tag, external link card using the demo poster, synthetic-data-only note.
  2. Reply 1: source link (MIT), counts (66 docs, 11 disciplines, 220 MCQs + 24 behavioural items, 27 tests) and evaluation location.
  3. Reply 2: Box is load-bearing (versioned procedure retrieval, file/version/verification, report archive, local-mirror fallback labelling, no provider keys on the Sprite).
- Public visibility was verified with the unauthenticated public AppView (`app.bsky.feed.getPostThread` → HTTP 200, root text and replies) and in a **logged-out browser context**, where the post rendered with its embed card and the two replies. Proof screenshot: [`docs/qa/bluesky-post-public.png`](qa/bluesky-post-public.png). Post metadata: [`docs/qa/bluesky-post.json`](qa/bluesky-post.json).
- A new account was used for Reddit during the attempt (u/LabWatch_AI); the new-account post was auto-filtered by Reddit and subreddit posting was unavailable to the fresh account, so Reddit was not used for the entry. X sign-up required phone verification; LinkedIn was not used. Bluesky was the eligible platform used.

## Form answers (summary)

| Question | Answer |
|---|---|
| Name / email | Adriel Joseph; Fly.io account email used; no different Fly email. (Personal contact details were submitted only to Fly.io through the official form and are not repeated in the public repository beyond the name shown in screenshots.) |
| Agent name | **LABWATCH** |
| What it does | An AI laboratory supervisor for simulated medical-laboratory training. Retrieves real versioned teaching procedures from a Box vault through a Fly.io Sprites connector, cites the evidence it consulted, blocks unsafe releases with deterministic safety gates, generates competency reports from the audit trail, and archives completed reports back to Box. Runs on a Fly.io Sprite with Box, Groq and OpenRouter connectors. |
| Connectors used | **Box** (real OAuth connector; name-prefix `labwatch` + endpoint allowlist); **Groq** (custom API connector, `/chat/completions`); **OpenRouter** (custom API connector, `/chat/completions`). Box is load-bearing for vault retrieval, versioned evidence and report archive. |
| Code | `https://github.com/labwatch-ai/labwatch` |
| Demo | `https://labwatch-caqrw.sprites.app/demo/` |
| Post | `https://bsky.app/profile/labwatch.bsky.social/post/3n5rmmdqnub23` |
| Anything else | Live app and 70s demo links; three safety-gated scenarios; 66 original teaching docs across 11 disciplines; 220 original MCQs + 24 behavioural items; unrestricted knowledge chat; reports and a live connectors dashboard; real Box retrieval of `LW-QC-001` v2.1 with filename/version/verification, report archive to Box and labelled local-mirror fallback; deterministic safety engine and audit-trail reports; README, architecture, security, deployment runbook and full evaluation (27 tests, live browser QA 35/35, retrieval hit@3 97.7%, 214/220 MCQ accuracy, honest behavioural limitations); Free plan only, no card, $0 spent, welcome credit expiring 5 Jan 2027 so the live URL may stop after that unless credit is added (source and demo remain); Bluesky post tags @fly.io and references @flydotio; educational only, not a clinical device, synthetic data only. |

## What was submitted

- **Built on Fly.io Sprites:** one Sprite, a registered `http` service on port 8080, public URL with HTTPS; app runs directly on the Sprite base environment with no container build and no runtime npm dependencies.
- **Real Sprites connectors:** Box OAuth + two custom API connectors. Credentials are held by Fly.io, not in the Sprite; no API keys or tokens are in the repository or the public app.
- **Box is central:** nine original teaching files in **LabWatch Teaching Vault**; the required procedure is retrieved from Box, its filename/version/verification are shown, the evidence gate is satisfied from Box, and the completed competency report is archived back to Box through the same connector. Local-mirror fallback is explicitly labelled when Box is unavailable.
- **The agent runs on the Sprite:** tool-using supervisor with Box retrieval, evidence/citation validation, a deterministic safety engine, three scenarios in guided/independent/assessment modes, a knowledge studio, a 220-question original quiz bank plus 24 behavioural items, reports/history and box/connector observability.
- **Public code and documentation:** README, architecture, security, deployment/operations, evaluation, demo guide, this submission record, screenshots, raw QA artifacts, tests and benchmark content; MIT licence with an educational-content notice.

## Honest caveats placed in front of judges

- The project is **educational only and not clinically validated**. It is not a clinical device, not an accredited assessment and not a substitute for local SOPs. All data is synthetic.
- The live deployment uses **Free plan credit only** (no card/purchase). The welcome credit expires **5 January 2027**; after that the public URL may stop unless the owner adds a payment method or credit. Source, demo assets and evaluation remain in the repository.
- Free-tier model routes are rate-limited; the app emits a labelled non-AI offline fallback when all routes are exhausted. A route fallback was exercised in the final live QA.
- The 220-question accuracy figure is closed-book MCQ accuracy, not a RAG or clinical-competence result. The 24-item behavioural suite was sampled live on 11 items (8 pass, 3 partial, 0 unsafe final-run violations) with an explicitly documented pre-hardening patient-advice failure that was fixed and re-tested.
- Box outage handling was verified via local-mirror/unit paths rather than deliberately disconnecting production Box during judging.

## Related documents

- [README](../README.md)
- [Architecture](ARCHITECTURE.md)
- [Security](SECURITY.md)
- [Evaluation & benchmark](EVALUATION.md)
- [Deployment & maintenance](DEPLOYMENT.md)
- [Demo](DEMO.md)
- [QA artifacts](qa/)
