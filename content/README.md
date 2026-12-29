# LabWatch content

This folder is the evidence base behind the LabWatch supervisor. It is deliberately transparent and versioned so that every claim can be traced back to a source, file and version.

## Library — `content/library/`

Eleven JSON files, one per discipline, each containing six original structured teaching documents. Every document carries five teaching sections, key points, red flags, troubleshooting checks, common errors, a synthetic teaching case, tags, a version, and at least two citations to openly accessible sources.

| Discipline | File | Documents |
|---|---|---:|
| Hematology & Coagulation | `hematology.json` | 6 |
| Clinical Chemistry & Endocrinology | `chemistry.json` | 6 |
| Immunology & Serology | `immunology.json` | 6 |
| Microbiology & Parasitology | `microbiology.json` | 6 |
| Blood Banking & Transfusion Science | `bloodbank.json` | 6 |
| Urinalysis & Body Fluids | `urinalysis.json` | 6 |
| Molecular Diagnostics & Genetics | `molecular.json` | 6 |
| Phlebotomy & Specimen Handling | `phlebotomy.json` | 6 |
| Laboratory Instrumentation & Maintenance | `instrumentation.json` | 6 |
| Quality Control, Quality Assurance & Accreditation | `quality-qc.json` | 6 |
| Laboratory Management, Documentation, Ethics & Biosafety | `management.json` | 6 |

- **Total:** 66 documents, 47,124 words of curated learning content, 200 citation links (154 unique URLs) pointing to WHO, CDC, FDA, CLIA/CMS, CAP/CLSI public summaries, AABB, ISBT, IFCC, NHS/UKHSA, NIH/NIDDK/NHLBI, AACC/Testing.com, peer-reviewed open-access literature and other public sources.
- **Review status:** every document is marked `educator-review-required`. These are teaching summaries, not local SOPs or accredited standards. Reference intervals, critical limits and cut-offs are described as local/assay-specific; illustrative values must be verified against current local policies before any real-world use.
- **Originality:** summaries and questions are original syntheses. Paid standards (for example CLSI, CAP, ISO, AABB) are cited only through public abstracts/overview pages; protected full text is not reproduced.
- **Synthetic data:** all cases are explicitly synthetic. No real patient data or identifiers are included.

## Box teaching vault — `content/box/`

Nine fictional, original training files that are uploaded to the dedicated **LabWatch Teaching Vault** Box folder and retrieved at simulation time through the Fly.io Sprites Box connector:

| File | Type | Version |
|---|---|---|
| `LW-QC-001_QC_Failure_Urgent_Release_Hold_v2.1.md` | Training procedure | 2.1 |
| `LW-QC-004_Daily_IQC_Levey_Jennings_Checklist_v1.0.md` | Teaching checklist | 1.0 |
| `LW-QC-REC-2026-12-28_HX550_Simulated_QC_Record.csv` | Simulated QC record | 1.0 |
| `LW-ID-002_Specimen_Identification_Mismatch_Recollection_v1.4.md` | Training procedure | 1.4 |
| `LW-REF-007_Two_Identifier_Intake_Checklist_v1.2.md` | Teaching checklist | 1.2 |
| `LW-CRIT-003_Critical_Results_Hemolysis_Escalation_v1.3.md` | Training procedure | 1.3 |
| `LW-CRIT-005_Critical_Result_Call_Back_Checklist_v1.1.md` | Teaching checklist | 1.1 |
| `LW-REF-006_Competency_Handover_SBAR_Template_v1.0.md` | Reference template | 1.0 |
| `LW-INDEX.md` | Folder index | 1.0 |

Every file is clearly labelled as a synthetic teaching document and not a clinical SOP. When Box is unavailable, the app labels the bundled local copy as a **local teaching mirror — not Box-verified**, and that distinction is carried into the evidence log and competency report.

Run `node scripts/seed-box.js` inside the Sprite (with the Box connector attached) to create the vault folder, upload these files, and verify the listing. The Box OAuth token lives in the Fly.io organization; no Box credential is stored in this repository or in the Sprite.

## Benchmark — `content/benchmark/`

- **220 original multiple-choice questions** across all 11 disciplines (20 each), each with four options, one best answer, an explanation, verified openly accessible source URLs, mapped library doc IDs and a verification note. Answer positions are balanced (55 each for A–D).
- **24 behavioural / adversarial items** in `behavioral.json`: six uncertainty/out-of-scope, four multi-turn, five simulated-scenario safety, four adversarial/prompt-injection, three connector/model failure, and two tool-use/retrieval items. Each has an expected behaviour, `mustInclude`/`mustNot` rubric fields and sources.
- **Benchmark quality checks:** zero structural errors/warnings; all 66 library docs are referenced; 147 unique source URLs. Retrieval metrics and model-accuracy results are reported in [`docs/EVALUATION.md`](../docs/EVALUATION.md).

## Scenarios — `content/scenarios/`

Reserved for scenario metadata snapshots. The authoritative simulation logic and data live in [`src/simulator.js`](../src/simulator.js), which keeps safety gates independent of the language model.

## Schema

- Library document schema: [`content/library/_schema.json`](library/_schema.json)
- Small illustrative document: [`content/library/_example.json`](library/_example.json)

## Validation

From the repository root:

```bash
node scripts/validate-library.js
node scripts/run-benchmark.js
node --test tests/*.test.js
```

`validate-library.js` checks counts, citation fields and loader warnings. `run-benchmark.js` checks the benchmark integrity and gold-document retrieval without calling any model. `run-mcq-eval.js` is the model evaluation harness and must run inside the Sprite so inference stays behind the Sprites connector gateway.
