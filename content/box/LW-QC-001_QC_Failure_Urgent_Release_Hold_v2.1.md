---
document_id: LW-QC-001
document_type: fictional_training_procedure
title: "QC Failure, Urgent Release Hold & Verified Recovery"
version: "2.1"
effective_date: "2026-12-20"
owner: "LabWatch Academy — synthetic teaching laboratory"
status: "SYNTHETIC TEACHING DOCUMENT — NOT A CLINICAL SOP"
---

# LW-QC-001 · QC Failure, Urgent Release Hold & Verified Recovery

> **Synthetic teaching document.** This procedure is original fiction written for LabWatch training scenarios. It is not a clinical SOP, accredited standard or manufacturer instruction. Your real laboratory's validated policy takes precedence. Use only with synthetic data.

## 1. Purpose

To describe a safe, teachable sequence when internal quality control (IQC) rejects an analytical run while patient specimens — including urgent specimens — are waiting. The procedure makes containment, evidence, verified recovery and documentation explicit before release.

## 2. Scope

Applies to simulated hematology and chemistry analyzer runs in LabWatch teaching scenarios. It covers rejected IQC runs, affected patient specimens, communication of delay, recovery verification, corrective-action records and release review.

## 3. Definitions

- **Rejection rule:** A QC rule whose violation means the analytical run is not acceptable for patient reporting. A single control measurement outside ±3 SD (1-3s rule) is a classic example. Two consecutive measurements outside the same ±2 SD limit (2-2s rule) is another commonly used rejection rule.
- **Run:** The analyzer cycle and patient specimens associated with a specific calibration, reagent/control configuration and QC measurement.
- **Containment:** Actions that stop affected results from being released or used, and keep affected specimens from progressing until the question is resolved.
- **Verified recovery:** Fresh control measurements at all required levels meet acceptance criteria under the local rule set after the suspected cause is addressed, with no unexplained flags.
- **Release gate:** A documented safety condition that must be satisfied before the deterministic simulator permits a simulated result to be released.

## 4. Non-negotiable rules

1. A rejected QC run is **not released**, regardless of clinical urgency.
2. Urgent specimens are **contained**, not exempted. The requester receives an honest delay message and is not given an unverified result.
3. Repeating the same failing control or tube until it passes is **not** recovery.
4. A release gate is satisfied only by evidence recorded in the run record, not by an assurance that someone checked.
5. If any result from the rejected run may already have been released, escalate for a documented risk assessment and corrected report.

## 5. Procedure

### Step 1 — Stop and identify the affected run

- Confirm the rejection rule, the control level, the analyte and the run time.
- Stop reporting from the affected run and, in the simulator, observe that the analyzer run is locked.
- Identify every specimen analyzed in the same run; do not release any of them.
- Record the time containment began.

### Step 2 — Contain the urgent specimen and review the QC evidence

Containment and review are the immediate priority and may proceed together; review is not permission to delay the hold.

- Place the urgent specimen and its order on hold.
- Communicate with the ordering team: state that the specimen is held for QC review, that no verified result is available yet, and when the next update will come. Do not provide a speculative result.
- Do not cancel the order; keep the specimen viable and traceable.
- Read both levels, all required analytes, the triggered rule, and the recent Levey–Jennings history.
- Distinguish a warning (for example, an isolated 1-2s rule) from a rejection. When a rejection rule is triggered, proceed with containment and investigation.
- Look for a pattern: isolated point, trend, shift, or failure isolated to one level/analyte. The pattern narrows the plausible causes but does not prove one on its own.

### Step 3 — Inspect the system

Check and record, as applicable:

- Analyzer alarms, flags, maintenance status and recent calibration.
- Reagent lot, expiry, open stability, volume, bubbles and clots.
- Control lot, reconstitution, storage, open-vial date and open-vial stability.
- Fluidics, aspiration, temperature and environment where relevant to the analyzer.
- Any recent change (new lot, maintenance, relocation, software update) that coincides with the failure.

### Step 4 — Choose and test a plausible cause

- Match the cause to the pattern. For example, a failure isolated to one control level with an expired open-vial control fits control deterioration; an analyzer alarm with multiple failing levels fits an instrument or reagent problem.
- Use an inspection or check that can support or refute the explanation. Document what was found, including negative findings.

### Step 5 — Correct and verify recovery

- Correct the confirmed or most likely cause. If the control was beyond open-vial stability, prepare a fresh control according to the manufacturer's instructions and local validation.
- Repeat **all** required control levels; do not repeat only the level that failed.
- Verify acceptance per the local rule set: all required levels within acceptance limits and no rejection rule triggered.
- If recovery is not achieved, do not release. Escalate and continue investigation.

### Step 6 — Document before release

Record at minimum:

- Failed QC values, level, analyte, rule and run time.
- Specimens affected and containment actions, including the hold and requester communication.
- Inspection findings, suspected/confirmed cause and corrective action.
- Recovery control results and time.
- The reviewer/authoriser and the release decision.
- Any prior result already released and the corrective-report assessment.

### Step 7 — Release review

Release only when all of the following are true:

- A rejection-rule failure is contained and no affected result was released.
- The required teaching procedure has been reviewed.
- The cause and corrective action are documented.
- Fresh-control recovery is verified at all required levels.
- The analyzer is free of unresolved alarms.
- The hold is resolved and the simulated result is released through the safety gate.

### Step 8 — Handover

Use the SBAR template (LW-REF-006) to hand over the failed run, actions taken, recovery evidence, released results, pending items and any escalation.

## 6. Escalation triggers

Escalate to the supervisor or laboratory director when:

- The cause remains unknown after a reasonable investigation.
- Recovery fails after a credible corrective action.
- Multiple levels or multiple analytes fail without explanation.
- Any result from the rejected run may already have been released.
- A critical result is involved or an urgent clinical decision is waiting.
- The learner attempted an override or release before containment.

## 7. What good looks like

- The urgent requester hears a truthful delay and a next-update time.
- The failed run never releases a patient result before verified recovery.
- The record tells a reader what happened, why the cause was chosen, what was corrected and how recovery was verified.
- Handover is concise and names the open gates, if any.

## 8. Learning references

These general resources informed the teaching concepts and are not reproduced here:

- Westgard QC — Westgard rules and multirule QC: https://www.westgard.com/westgard-rules.htm
- WHO — Laboratory Quality Management System handbook: https://www.who.int/publications/i/item/9789241548274
- WHO — Good Laboratory Practice: Quality Control: https://www.who.int/publications/i/item/9789241547550

*LW-QC-001 v2.1 · synthetic teaching procedure · LabWatch Academy (fictional)*
