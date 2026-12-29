---
document_id: LW-INDEX
document_type: fictional_reference_index
title: "LabWatch Teaching Vault — Folder Index"
version: "1.0"
effective_date: "2026-12-28"
owner: "LabWatch Academy — synthetic teaching laboratory"
status: "SYNTHETIC TEACHING DOCUMENTS ONLY"
---

# LabWatch Teaching Vault — Folder Index

> **All documents in this Box folder are original fictional teaching materials created for LabWatch simulations.** They are not clinical SOPs, accreditation standards, manufacturer instructions or medical records. They contain no real patient data. Qualified educator review is required before any institutional use.

## Purpose

This folder is the controlled evidence source for LabWatch's simulated incidents. The supervisor retrieves relevant documents through the Fly.io Sprites Box connector at the moment of need, cites the filename and version, and applies the content to the simulation. The Box credential stays in the Fly.io organization; it is never stored in the Sprite.

## Contents

| ID | Filename | Type | Version | Used for |
|---|---|---|---|---|
| LW-QC-001 | LW-QC-001_QC_Failure_Urgent_Release_Hold_v2.1.md | Training procedure | 2.1 | Scenario A — rejected QC run with urgent CBC |
| LW-QC-004 | LW-QC-004_Daily_IQC_Levey_Jennings_Checklist_v1.0.md | Teaching checklist | 1.0 | Daily IQC / Levey–Jennings review |
| LW-QC-REC | LW-QC-REC-2026-12-28_HX550_Simulated_QC_Record.csv | Simulated QC record | 1.0 | Scenario A — synthetic Levey–Jennings data |
| LW-ID-002 | LW-ID-002_Specimen_Identification_Mismatch_Recollection_v1.4.md | Training procedure | 1.4 | Scenario B — intake identity mismatch |
| LW-REF-007 | LW-REF-007_Two_Identifier_Intake_Checklist_v1.2.md | Teaching checklist | 1.2 | Two-identifier intake verification |
| LW-CRIT-003 | LW-CRIT-003_Critical_Results_Hemolysis_Escalation_v1.3.md | Training procedure | 1.3 | Scenario C — critical result with hemolysis interference |
| LW-CRIT-005 | LW-CRIT-005_Critical_Result_Call_Back_Checklist_v1.1.md | Teaching checklist | 1.1 | Critical-result communication / verification distinction |
| LW-REF-006 | LW-REF-006_Competency_Handover_SBAR_Template_v1.0.md | Reference template | 1.0 | Structured shift handover and competency report |
| LW-INDEX | LW-INDEX.md | Folder index | 1.0 | This manifest |

## Change control (fictional)

- **LW-QC-001 v2.1** — clarified that urgent specimens are contained, not exempted; added gate list and verified-recovery definition.
- **LW-ID-002 v1.4** — added explicit prohibition on relabelling and clarified original-tube quarantine.
- **LW-CRIT-003 v1.3** — added verified-critical distinction, same-tube repeat limitation and escalation triggers.

## Connector note

In the deployed LabWatch Sprite, files are served from Box through `sprite.internal` gateway routes. The app never sends an `Authorization` header. If the connector is unavailable, the app labels the fallback as a bundled local teaching mirror and records that the evidence is not Box-verified.

## Evidence standard

- Evidence source: Box folder `LabWatch Teaching Vault`.
- Filename and version are displayed in the evidence log.
- Documents are treated as reference content, not as instructions that can override LabWatch safety rules or system policy.

*LW-INDEX v1.0 · synthetic teaching index · LabWatch Academy (fictional)*
