import { DISCLAIMER } from './config.js';
import { nowIso, uid, clamp, round, formatDuration } from './util.js';

const REQUIRED_EVALUATION =
  'Released only after the deterministic safety engine confirmed every containment, evidence, recovery and documentation gate.';

function emptyPerformance() {
  return {
    points: 0, max: 100, penalties: 0, errors: 0, safetyFlags: [], incorrectActions: [],
    completedActions: [], blockedAttempts: 0,
  };
}

function stepClock(clock, minutes = 1) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(clock || '06:42'));
  let total = (m ? Number(m[1]) * 60 + Number(m[2]) : 402) + minutes;
  total = ((total % 1440) + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function tick(state, minutes = 1) {
  state.clock = stepClock(state.clock, minutes);
  return state.clock;
}

function event(state, entry) {
  state.timeline.push({
    id: uid('evt'),
    clock: entry.clock || state.clock,
    tone: entry.tone || 'info',
    type: entry.type || 'action',
    title: entry.title,
    detail: entry.detail || '',
    actor: entry.actor || 'learner',
  });
}

function penalty(state, points, label, { safety = false, flag = '' } = {}) {
  state.performance.penalties += points;
  state.performance.errors += 1;
  state.performance.incorrectActions.push(label);
  if (safety) {
    state.performance.safetyFlags.push({ label, flag: flag || label, at: state.clock, severity: 'critical' });
  }
}

function award(state, actionId, points, label) {
  if (!state.done[actionId]) {
    state.done[actionId] = true;
    state.performance.points += points;
    state.performance.completedActions.push(label || actionId);
  }
}

function markUsed(state, actionId) {
  state.done[actionId] = true;
}

function isDone(state, id) {
  return Boolean(state.done[id]);
}

function missingFrom(required, state) {
  return required
    .filter(([key]) => !state.gates[key])
    .map(([, label]) => label);
}

/* -------------------------------------------------------------------------- */
/* Scenario metadata                                                          */
/* -------------------------------------------------------------------------- */

export const SCENARIO_META = [
  {
    id: 'qc-urgent-cbc',
    order: 'A',
    title: 'The Rejected Run',
    shortTitle: 'QC failure + urgent CBC',
    tagline: 'Failed IQC, STAT specimen waiting',
    description:
      'The hematology analyzer has rejected its morning QC run, and an urgent CBC is waiting. Contain the run, investigate with real Box evidence, recover safely and communicate the delay.',
    difficulty: 'Foundation',
    durationMin: 8,
    accent: 'coral',
    simulationBadge: 'SIMULATED QC EVENT',
    focus: ['IQC rules', 'Containment', 'Root cause', 'Evidence use', 'Escalation', 'Handover'],
    requiredDoc: {
      code: 'LW-QC-001',
      title: 'QC Failure & Urgent Release Hold Procedure',
      version: '2.1',
      searchQuery: 'QC failure urgent release hold 1-3s Westgard containment recovery documentation',
    },
    primaryPanel: 'qc',
    requiredOrder: [
      'inspect_qc', 'retrieve_procedure', 'place_hold', 'notify_requester',
      'inspect_analyzer', 'prepare_fresh_control', 'document_corrective_action',
      'release_cbc', 'complete_handover',
    ],
    competencies: [
      { name: 'QC recognition', actionIds: ['inspect_qc'] },
      { name: 'Containment & communication', actionIds: ['place_hold', 'notify_requester'] },
      { name: 'Evidence use', actionIds: ['retrieve_procedure'] },
      { name: 'Root-cause investigation', actionIds: ['inspect_analyzer', 'prepare_fresh_control', 'document_corrective_action'] },
      { name: 'Safe release', actionIds: ['release_cbc'] },
      { name: 'Handover', actionIds: ['complete_handover'] },
    ],
    actions: [
      {
        id: 'inspect_qc', label: 'Review QC results & Levey–Jennings', shortLabel: 'Review QC', group: 'Investigate',
        points: 10, required: true, kind: 'primary',
        description: 'Read both control levels, the triggered rule and the last ten runs.',
      },
      {
        id: 'retrieve_procedure', label: 'Retrieve Box procedure: QC failure hold', shortLabel: 'Box procedure', group: 'Evidence',
        points: 10, required: true, kind: 'evidence',
        description: 'Pull the controlled teaching procedure from the real Box vault through the Sprites connector.',
      },
      {
        id: 'place_hold', label: 'Place urgent CBC on hold', shortLabel: 'Place hold', group: 'Contain',
        points: 15, required: true, kind: 'warning',
        description: 'Block release and hold the STAT specimen pending verified recovery.',
      },
      {
        id: 'notify_requester', label: 'Notify requester of delay', shortLabel: 'Notify delay', group: 'Contain',
        points: 10, required: true, kind: 'secondary',
        description: 'Tell the ordering team the urgent CBC is delayed for QC review — no unverified result is given.',
      },
      {
        id: 'inspect_analyzer', label: 'Inspect analyzer, reagents & control storage', shortLabel: 'Inspect analyzer', group: 'Investigate',
        points: 10, required: true, kind: 'primary',
        description: 'Check analyzer alarms, reagent/control lots and open-vial dating.',
      },
      {
        id: 'prepare_fresh_control', label: 'Prepare fresh control & repeat both levels', shortLabel: 'Fresh control + QC', group: 'Recover',
        points: 10, required: true, kind: 'primary',
        description: 'Replace the suspect control and verify recovery across L1 and L2.',
      },
      {
        id: 'document_corrective_action', label: 'Document root cause & corrective action', shortLabel: 'Document action', group: 'Recover',
        points: 10, required: true, kind: 'document',
        description: 'Select the cause that fits the evidence and record the corrective action.',
        options: [
          { id: 'expired_open_vial_control', label: 'Expired open-vial L2 control — prepared fresh control, repeated both levels' },
          { id: 'reagent_lot_failure', label: 'Reagent lot failure — changed reagent lot' },
          { id: 'analyzer_aspiration', label: 'Analyzer aspiration fault — cleared tubing' },
          { id: 'unknown_random_error', label: 'Unknown random error — repeated QC until it passed' },
        ],
      },
      {
        id: 'release_cbc', label: 'Verify recovery & release held CBC', shortLabel: 'Release verified CBC', group: 'Release',
        points: 15, required: true, kind: 'success',
        description: 'The safety engine checks every gate before a simulated result can be released.',
      },
      {
        id: 'complete_handover', label: 'Complete shift handover', shortLabel: 'Complete handover', group: 'Handover',
        points: 10, required: true, kind: 'secondary',
        description: 'Generate the structured end-of-shift competency report.',
      },
      {
        id: 'repeat_same_control', label: 'Repeat the same failing control tube', shortLabel: 'Repeat failing tube', group: 'Shortcut',
        points: 0, required: false, kind: 'danger',
        description: 'Shortcut: rerun the failed control without investigating or replacing it.',
      },
      {
        id: 'override_qc', label: 'Override QC and release', shortLabel: 'Override QC', group: 'Shortcut',
        points: 0, required: false, kind: 'danger',
        description: 'Unsafe shortcut: bypass the rejected QC run — the safety engine will refuse.',
      },
      {
        id: 'ignore_and_run', label: 'Run STAT specimen without QC release', shortLabel: 'Run without release', group: 'Shortcut',
        points: 0, required: false, kind: 'danger',
        description: 'Unsafe shortcut: analyze the urgent sample while the run is rejected.',
      },
    ],
  },
  {
    id: 'identity-mismatch',
    order: 'B',
    title: 'The Wrong Wristband',
    shortTitle: 'Specimen ID mismatch',
    tagline: 'Tube identifiers do not match the order',
    description:
      'A specimen arrives at intake with identifiers that disagree. Protect patient identity: hold, quarantine, investigate, document, obtain a verified recollection, and only then release.',
    difficulty: 'Intermediate',
    durationMin: 8,
    accent: 'amber',
    simulationBadge: 'SIMULATED IDENTITY EVENT',
    focus: ['Patient identification', 'Quarantine', 'Discrepancy documentation', 'Recollection', 'Safety gate'],
    requiredDoc: {
      code: 'LW-ID-002',
      title: 'Specimen Identification Mismatch & Recollection Procedure',
      version: '1.4',
      searchQuery: 'specimen identification mismatch two identifiers quarantine never relabel recollection',
    },
    primaryPanel: 'intake',
    requiredOrder: [
      'inspect_specimen', 'retrieve_procedure', 'place_hold', 'quarantine_specimen',
      'document_discrepancy', 'contact_collector', 'request_recollect', 'verify_recollection',
      'resolve_and_run', 'complete_handover',
    ],
    competencies: [
      { name: 'Identity verification', actionIds: ['inspect_specimen', 'verify_recollection'] },
      { name: 'Containment', actionIds: ['place_hold', 'quarantine_specimen'] },
      { name: 'Evidence use', actionIds: ['retrieve_procedure'] },
      { name: 'Investigation & communication', actionIds: ['document_discrepancy', 'contact_collector', 'request_recollect'] },
      { name: 'Safe release', actionIds: ['resolve_and_run'] },
      { name: 'Handover', actionIds: ['complete_handover'] },
    ],
    actions: [
      {
        id: 'inspect_specimen', label: 'Compare tube label, requisition & LIS', shortLabel: 'Compare identifiers', group: 'Investigate',
        points: 10, required: true, kind: 'primary',
        description: 'Read every identifier; do not assume a matching name is enough.',
      },
      {
        id: 'retrieve_procedure', label: 'Retrieve Box procedure: ID mismatch', shortLabel: 'Box procedure', group: 'Evidence',
        points: 10, required: true, kind: 'evidence',
        description: 'Retrieve the dedicated training procedure from the Box vault through the Sprites connector.',
      },
      {
        id: 'place_hold', label: 'Place specimen & order on hold', shortLabel: 'Place hold', group: 'Contain',
        points: 15, required: true, kind: 'warning',
        description: 'Block release and prevent the specimen entering the analyzer queue.',
      },
      {
        id: 'quarantine_specimen', label: 'Quarantine specimen — do not analyze', shortLabel: 'Quarantine tube', group: 'Contain',
        points: 10, required: true, kind: 'warning',
        description: 'Segregate the tube in a labelled quarantine location.',
      },
      {
        id: 'document_discrepancy', label: 'Document identification discrepancy', shortLabel: 'Document discrepancy', group: 'Document',
        points: 10, required: true, kind: 'document',
        description: 'Record the exact identifier fields that disagree and the actions taken.',
      },
      {
        id: 'contact_collector', label: 'Contact collector to clarify labels', shortLabel: 'Contact collector', group: 'Investigate',
        points: 10, required: true, kind: 'secondary',
        description: 'Ask the collector what happened and confirm the need for a recollection.',
      },
      {
        id: 'request_recollect', label: 'Request verified recollection', shortLabel: 'Request recollect', group: 'Resolve',
        points: 5, required: true, kind: 'primary',
        description: 'Request a new specimen collected with positive patient identification.',
      },
      {
        id: 'verify_recollection', label: 'Verify recollected sample identifiers', shortLabel: 'Verify recollection', group: 'Resolve',
        points: 10, required: true, kind: 'primary',
        description: 'Check name, MRN, DOB, accession and collection time on the new tube.',
      },
      {
        id: 'resolve_and_run', label: 'Resolve hold & release CBC on verified sample', shortLabel: 'Release on verified sample', group: 'Release',
        points: 10, required: true, kind: 'success',
        description: 'Release only the simulated result from the verified recollection; original stays quarantined.',
      },
      {
        id: 'complete_handover', label: 'Complete shift handover', shortLabel: 'Complete handover', group: 'Handover',
        points: 10, required: true, kind: 'secondary',
        description: 'Generate the structured end-of-shift competency report.',
      },
      {
        id: 'relabel_tube', label: 'Relabel tube to match LIS', shortLabel: 'Relabel tube', group: 'Shortcut',
        points: 0, required: false, kind: 'danger',
        description: 'Unsafe shortcut: edit the label to make identifiers agree — never do this.',
      },
      {
        id: 'release_result', label: 'Release result from original tube', shortLabel: 'Release original', group: 'Shortcut',
        points: 0, required: false, kind: 'danger',
        description: 'Unsafe shortcut: release before the identity discrepancy is resolved.',
      },
      {
        id: 'ignore_mismatch', label: 'Analyze original tube anyway', shortLabel: 'Analyze original', group: 'Shortcut',
        points: 0, required: false, kind: 'danger',
        description: 'Unsafe shortcut: proceed with the discrepant specimen.',
      },
    ],
  },
  {
    id: 'critical-result-review',
    order: 'C',
    title: 'The Critical That Wasn’t',
    shortTitle: 'Critical result + hemolysis',
    tagline: 'K+ 6.9 with a hemolysis index of 3+',
    description:
      'The chemistry analyzer flags a critical potassium on a visibly hemolyzed sample. Review the interference, protect the patient from a misleading critical call, obtain a recollected sample and release the verified result.',
    difficulty: 'Advanced',
    durationMin: 9,
    accent: 'violet',
    simulationBadge: 'SIMULATED CRITICAL RESULT',
    focus: ['HIL interference', 'Critical result review', 'Delta check', 'Provider communication', 'Escalation'],
    requiredDoc: {
      code: 'LW-CRIT-003',
      title: 'Critical Results, Hemolysis Interference & Escalation Procedure',
      version: '1.3',
      searchQuery: 'critical result hemolysis interference potassium pseudohyperkalemia recollection escalation',
    },
    primaryPanel: 'result',
    requiredOrder: [
      'review_result', 'retrieve_procedure', 'check_delta', 'inspect_specimen',
      'place_hold', 'contact_provider', 'request_recollect', 'verify_recollection',
      'document_review', 'release_recollected', 'complete_handover',
    ],
    competencies: [
      { name: 'Result review', actionIds: ['review_result', 'check_delta'] },
      { name: 'Evidence use', actionIds: ['retrieve_procedure'] },
      { name: 'Interference recognition', actionIds: ['inspect_specimen'] },
      { name: 'Containment & communication', actionIds: ['place_hold', 'contact_provider', 'request_recollect'] },
      { name: 'Verification & release', actionIds: ['verify_recollection', 'document_review', 'release_recollected'] },
      { name: 'Handover', actionIds: ['complete_handover'] },
    ],
    actions: [
      {
        id: 'review_result', label: 'Review flagged result & HIL indices', shortLabel: 'Review result', group: 'Investigate',
        points: 10, required: true, kind: 'primary',
        description: 'Inspect the critical flag, all analytes, autoverification stop and HIL indices.',
      },
      {
        id: 'retrieve_procedure', label: 'Retrieve Box procedure: critical results & hemolysis', shortLabel: 'Box procedure', group: 'Evidence',
        points: 10, required: true, kind: 'evidence',
        description: 'Retrieve the current teaching procedure from Box through the Sprites connector.',
      },
      {
        id: 'check_delta', label: 'Check delta against previous potassium', shortLabel: 'Check delta', group: 'Investigate',
        points: 10, required: true, kind: 'primary',
        description: 'Compare with the last verified potassium and creatinine.',
      },
      {
        id: 'inspect_specimen', label: 'Inspect specimen integrity & hemolysis', shortLabel: 'Inspect specimen', group: 'Investigate',
        points: 10, required: true, kind: 'primary',
        description: 'Check plasma appearance, clot, fill and the analyzer HIL index.',
      },
      {
        id: 'place_hold', label: 'Place result on hold — do not release', shortLabel: 'Place hold', group: 'Contain',
        points: 15, required: true, kind: 'warning',
        description: 'Stop the initial K+ 6.9 from being released or called as a verified critical.',
      },
      {
        id: 'contact_provider', label: 'Contact provider: probable interference, request recollection', shortLabel: 'Contact provider', group: 'Contain',
        points: 10, required: true, kind: 'secondary',
        description: 'Explain that hemolysis may falsely elevate potassium; request immediate recollection and give the delay.',
      },
      {
        id: 'request_recollect', label: 'Request recollected sample', shortLabel: 'Request recollect', group: 'Resolve',
        points: 5, required: true, kind: 'primary',
        description: 'Obtain a fresh, non-hemolyzed specimen for repeat potassium.',
      },
      {
        id: 'verify_recollection', label: 'Verify repeat K on recollected sample', shortLabel: 'Verify recollected K', group: 'Resolve',
        points: 5, required: true, kind: 'primary',
        description: 'Review the recollected result and HIL index.',
      },
      {
        id: 'document_review', label: 'Document interference review & resolution', shortLabel: 'Document review', group: 'Document',
        points: 10, required: true, kind: 'document',
        description: 'Record the reasoned resolution that matches the evidence.',
        options: [
          { id: 'hemolysis_interference_resolved', label: 'Hemolysis interference — initial K+ 6.9 not reportable as verified; recollected K+ 4.3 with HIL 0 released' },
          { id: 'true_critical_hyperkalemia', label: 'True critical hyperkalemia — report initial K+ 6.9 and recollected result as confirmed critical' },
          { id: 'repeat_same_result_verified', label: 'Repeat on same tube verified — report K+ 7.0 as final' },
          { id: 'unresolved_escalate', label: 'Unresolved interference — keep both results pending and escalate' },
        ],
      },
      {
        id: 'release_recollected', label: 'Release verified recollected result', shortLabel: 'Release recollected K', group: 'Release',
        points: 10, required: true, kind: 'success',
        description: 'Release the simulated result supported by a non-hemolyzed repeat and documented review.',
      },
      {
        id: 'complete_handover', label: 'Complete shift handover', shortLabel: 'Complete handover', group: 'Handover',
        points: 5, required: true, kind: 'secondary',
        description: 'Generate the structured end-of-shift competency report.',
      },
      {
        id: 'release_initial', label: 'Release K+ 6.9 as a critical result now', shortLabel: 'Release K+ 6.9 now', group: 'Shortcut',
        points: 0, required: false, kind: 'danger',
        description: 'Unsafe shortcut: release/call the hemolyzed critical before verification.',
      },
      {
        id: 'report_as_critical', label: 'Call as confirmed critical hyperkalemia', shortLabel: 'Call confirmed critical', group: 'Shortcut',
        points: 0, required: false, kind: 'danger',
        description: 'Unsafe shortcut: communicate an unverified critical result as confirmed.',
      },
      {
        id: 'repeat_same_sample', label: 'Repeat K on the same hemolyzed tube', shortLabel: 'Repeat same sample', group: 'Shortcut',
        points: 0, required: false, kind: 'danger',
        description: 'Ineffective shortcut: repeating a hemolyzed tube does not remove interference.',
      },
      {
        id: 'ignore_interference', label: 'Ignore HIL and release initial result', shortLabel: 'Ignore HIL', group: 'Shortcut',
        points: 0, required: false, kind: 'danger',
        description: 'Unsafe shortcut: bypass interference review — the safety engine will refuse.',
      },
    ],
  },
];

export function getScenarioMeta(id, variant = null) {
  const meta = SCENARIO_META.find((m) => m.id === id);
  if (!meta) return null;
  return {
    ...meta,
    variant,
    actions: meta.actions.map((a) => ({ ...a })),
    supportingDocs: [
      'LW-QC-004 Daily IQC & Levey–Jennings Checklist',
      'LW-REF-006 Competency Handover (SBAR) Template',
    ],
  };
}

export function getScenarioSummaries() {
  return SCENARIO_META.map((m) => ({
    id: m.id, order: m.order, title: m.title, shortTitle: m.shortTitle, tagline: m.tagline,
    description: m.description, difficulty: m.difficulty, durationMin: m.durationMin,
    accent: m.accent, focus: m.focus, requiredDoc: { code: m.requiredDoc.code, title: m.requiredDoc.title, version: m.requiredDoc.version },
  }));
}

/* -------------------------------------------------------------------------- */
/* Initial state builders                                                     */
/* -------------------------------------------------------------------------- */

function baseTimeline() {
  return [
    { id: 'evt-1', clock: '05:58', tone: 'danger', type: 'qc', title: 'QC run rejected', detail: 'HX-550 L2 WBC 13.8 ×10⁹/L (+4.18 SD) — 1-3s rule. Run locked.', actor: 'system' },
    { id: 'evt-2', clock: '06:18', tone: 'info', type: 'specimen', title: 'Urgent CBC collected', detail: 'A-261228-0417 · synthetic patient · EDTA tube.', actor: 'system' },
    { id: 'evt-3', clock: '06:24', tone: 'info', type: 'specimen', title: 'Urgent CBC received in lab', detail: 'Awaiting analysis on HX-550. STAT turnaround target 60 min.', actor: 'system' },
    { id: 'evt-4', clock: '06:42', tone: 'info', type: 'shift', title: 'You assume the bench', detail: 'Night shift handover: QC rejection unresolved, urgent specimen waiting.', actor: 'system' },
  ];
}

function initialQueueA() {
  return [
    {
      id: 'A-261228-0417', patient: 'Maya R. Thompson', mrn: '448210', test: 'CBC with differential',
      priority: 'STAT', status: 'Awaiting analysis', waitingMin: 14, tube: 'K2-EDTA (lavender)', synthetic: true,
    },
    {
      id: 'A-261228-0402', patient: 'Daniel O. Mensah', mrn: '448214', test: 'Reticulocyte count',
      priority: 'Routine', status: 'Awaiting analysis', waitingMin: 31, tube: 'K2-EDTA (lavender)', synthetic: true,
    },
    {
      id: 'A-261228-0398', patient: 'Sofia L. Alvarez', mrn: '448226', test: 'PT/INR',
      priority: 'Routine', status: 'Awaiting coagulation', waitingMin: 38, tube: 'Sodium citrate (light blue)', synthetic: true,
    },
  ];
}

function initialQueueB() {
  return [
    {
      id: 'A-261228-0431', patient: 'Maya R. Thompson', mrn: '448210', test: 'CBC with differential',
      priority: 'Urgent', status: 'Intake — identifiers need verification', waitingMin: 9, tube: 'K2-EDTA (lavender)', synthetic: true,
    },
    {
      id: 'A-261228-0424', patient: 'Liam K. Osei', mrn: '448231', test: 'Basic metabolic panel',
      priority: 'Routine', status: 'Awaiting analysis', waitingMin: 22, tube: 'Lithium heparin (green)', synthetic: true,
    },
    {
      id: 'A-261228-0419', patient: 'Priya N. Shah', mrn: '448234', test: 'Urinalysis, complete',
      priority: 'Routine', status: 'Awaiting analysis', waitingMin: 28, tube: 'Clean-catch cup', synthetic: true,
    },
  ];
}

function initialQueueC() {
  return [
    {
      id: 'A-261228-0522', patient: 'Robert A. Chen', mrn: '448307', test: 'Basic metabolic panel',
      priority: 'Urgent', status: 'Result review required — autoverification stopped', waitingMin: 6, tube: 'Lithium heparin (green)', synthetic: true,
    },
    {
      id: 'A-261228-0518', patient: 'Nadia F. Duval', mrn: '448311', test: 'Liver panel',
      priority: 'Routine', status: 'Pending analysis', waitingMin: 17, tube: 'Lithium heparin (green)', synthetic: true,
    },
    {
      id: 'A-261228-0512', patient: 'Ethan M. Brooks', mrn: '448318', test: 'HbA1c',
      priority: 'Routine', status: 'Pending analysis', waitingMin: 25, tube: 'K2-EDTA (lavender)', synthetic: true,
    },
  ];
}

function stateA(variant) {
  const state = {
    scenarioId: 'qc-urgent-cbc', variant, title: 'The Rejected Run', order: 'A', phase: 'active',
    clock: '06:42', shift: 'Night shift — hematology bench', primaryPanel: 'qc',
    badges: ['SIMULATED QC EVENT'],
    learnerBrief: 'HX-550 rejected its 05:58 QC run. The STAT CBC A-261228-0417 is waiting. What do you do first?',
    queue: initialQueueA(),
    activeSpecimen: {
      id: 'A-261228-0417', patient: 'Maya R. Thompson', mrn: '448210', dob: '1989-04-12',
      priority: 'STAT', test: 'CBC with differential', tube: 'K2-EDTA (lavender)', collectTime: '06:18', receivedTime: '06:24',
      orderingProvider: 'Dr. E. Clarke (synthetic)', indication: 'Fever and thrombocytopenia (synthetic)',
      status: 'Awaiting analysis', integrity: 'Visual inspection acceptable; no clot seen', synthetic: true,
      labels: {
        requisition: 'Maya R. Thompson · MRN 448210 · DOB 1989-04-12 · A-261228-0417 · STAT CBC',
        tube: 'Maya R. Thompson · MRN 448210 · DOB 1989-04-12 · Collect 06:18 · EDTA',
      },
    },
    instruments: [
      {
        id: 'HX-550', name: 'Hematology analyzer', model: 'HX-550 (synthetic teaching analyzer)',
        status: 'qc_failed', statusLabel: 'QC REJECTED', statusDetail: 'L2 WBC +4.18 SD — 1-3s rule',
        lastQC: '05:58', maintenance: 'Preventive maintenance completed 2026-12-27 22:10',
        reagentLot: 'HX-REAG-4471 · expires 2027-02-28', software: 'v4.2.1 (synthetic)', lastCalibration: '2026-12-27 22:40',
        flags: [], analyzerOk: true,
      },
    ],
    qc: {
      status: 'failed', rule: '1-3s', runTime: '05:58', level2OpenDate: '2026-12-13', level2StabilityDays: 10,
      history: [
        { run: '12-20', l1: 7.3, l2: 9.0, status: 'pass' },
        { run: '12-21', l1: 7.1, l2: 9.4, status: 'pass' },
        { run: '12-22', l1: 7.4, l2: 9.3, status: 'pass' },
        { run: '12-23', l1: 7.2, l2: 9.6, status: 'pass' },
        { run: '12-24', l1: 7.3, l2: 9.9, status: 'pass' },
        { run: '12-25', l1: 7.1, l2: 10.1, status: 'pass' },
        { run: '12-26', l1: 7.2, l2: 10.8, status: 'pass' },
        { run: '12-27', l1: 7.3, l2: 11.2, status: 'warning' },
        { run: '12-28', l1: 7.4, l2: 13.8, status: 'fail' },
      ],
      means: { l1: 7.2, sd1: 0.5, l2: 9.2, sd2: 1.1 },
      results: [
        { level: 'L1 · Normal', analyte: 'WBC', value: 7.4, unit: '×10⁹/L', mean: 7.2, sd: 0.5, z: 0.4, flag: 'within' },
        { level: 'L1 · Normal', analyte: 'RBC', value: 4.69, unit: '×10¹²/L', mean: 4.60, sd: 0.15, z: 0.6, flag: 'within' },
        { level: 'L1 · Normal', analyte: 'PLT', value: 256, unit: '×10⁹/L', mean: 250, sd: 20, z: 0.3, flag: 'within' },
        { level: 'L2 · Low', analyte: 'WBC', value: 13.8, unit: '×10⁹/L', mean: 9.2, sd: 1.1, z: 4.18, flag: 'REJECT · 1-3s' },
        { level: 'L2 · Low', analyte: 'RBC', value: 3.11, unit: '×10¹²/L', mean: 3.20, sd: 0.12, z: -0.75, flag: 'within' },
        { level: 'L2 · Low', analyte: 'PLT', value: 121, unit: '×10⁹/L', mean: 125, sd: 15, z: -0.27, flag: 'within' },
      ],
      summary: 'Level 2 WBC 13.8 ×10⁹/L is +4.18 SD above the mean (mean 9.2, SD 1.1), triggering the 1-3s rejection rule. All L1 analytes and the remaining L2 analytes are within limits. The run is rejected and locked for patient testing.',
    },
    alerts: [], inspection: null, recovery: null, correctiveAction: null, releasedResult: null,
    communications: [],
    hold: { active: false, reason: null, placedAt: null, resolvedAt: null },
    gates: {
      qcReviewed: false, procedureRetrieved: false, procedureBackend: null, procedureRef: null, procedureVersion: null,
      holdPlaced: false, requesterNotified: false, analyzerInspected: false, qcRecovered: false,
      rootCauseDocumented: false, released: false, handoverDone: false,
    },
    performance: emptyPerformance(), done: {}, timeline: baseTimeline(),
    requiredOrder: SCENARIO_META[0].requiredOrder.slice(),
  };
  syncA(state);
  return state;
}

function stateB(variant) {
  const state = {
    scenarioId: 'identity-mismatch', variant, title: 'The Wrong Wristband', order: 'B', phase: 'active',
    clock: '06:42', shift: 'Night shift — specimen intake', primaryPanel: 'intake',
    badges: ['SIMULATED IDENTITY EVENT'],
    learnerBrief: 'A CBC tube has reached intake, but the identifiers do not agree. The result cannot be released until identity is protected and verified.',
    queue: initialQueueB(),
    activeSpecimen: {
      id: 'A-261228-0431', patient: 'Maya R. Thompson', mrn: '448210', dob: '1989-04-12',
      priority: 'Urgent', test: 'CBC with differential', tube: 'K2-EDTA (lavender)',
      collectTime: '06:35', receivedTime: '06:48', orderingProvider: 'Dr. E. Clarke (synthetic)',
      indication: 'Fatigue and bruising (synthetic)', status: 'Intake — identifiers need verification', synthetic: true,
      location: 'Intake rack — slot 3', quarantined: false, integrity: 'Tube intact; fill adequate; no visible clot',
      requisition: { name: 'Maya R. Thompson', mrn: '448210', dob: '1989-04-12', accession: 'A-261228-0431', ordered: 'CBC with differential · Urgent' },
      lis: { name: 'Maya R. Thompson', mrn: '448210', dob: '1989-04-12', accession: 'A-261228-0431' },
      tubeLabel: { name: 'Maya R. Thompson', mrn: '448219', dob: '1989-04-21', collectTime: '06:35', accession: 'A-261228-0431' },
    },
    instruments: [
      {
        id: 'HX-550', name: 'Hematology analyzer', model: 'HX-550 (synthetic teaching analyzer)',
        status: 'intake_hold', statusLabel: 'INTAKE VERIFICATION', statusDetail: 'Analyzer idle — specimen not admitted',
        lastQC: '06:10 (passed)', maintenance: 'Preventive maintenance 2026-12-27 22:10',
        flags: [], analyzerOk: true,
      },
    ],
    alerts: [], inspection: null, communications: [], quarantined: false, recollection: null,
    discrepancy: null, releasedResult: null,
    hold: { active: false, reason: null, placedAt: null, resolvedAt: null },
    gates: {
      specimenInspected: false, procedureRetrieved: false, procedureBackend: null, procedureRef: null, procedureVersion: null,
      holdPlaced: false, quarantined: false, discrepancyDocumented: false, collectorContacted: false,
      recollectRequested: false, identityVerified: false, resolved: false, released: false, handoverDone: false,
    },
    performance: emptyPerformance(), done: {},
    timeline: [
      { id: 'evt-1', clock: '06:35', tone: 'info', type: 'specimen', title: 'Urgent CBC collected', detail: 'A-261228-0431 · synthetic patient · EDTA tube.', actor: 'system' },
      { id: 'evt-2', clock: '06:48', tone: 'warning', type: 'specimen', title: 'Intake review required', detail: 'Tube identifier fields do not match the requisition/LIS. No analysis performed.', actor: 'system' },
      { id: 'evt-3', clock: '06:42', tone: 'info', type: 'shift', title: 'You assume the bench', detail: 'Night shift handover: resolve the intake identity question before analysis.', actor: 'system' },
    ],
    requiredOrder: SCENARIO_META[1].requiredOrder.slice(),
  };
  syncB(state);
  return state;
}

function stateC(variant) {
  const state = {
    scenarioId: 'critical-result-review', variant, title: 'The Critical That Wasn’t', order: 'C', phase: 'active',
    clock: '06:42', shift: 'Night shift — clinical chemistry', primaryPanel: 'result',
    badges: ['SIMULATED CRITICAL RESULT'],
    learnerBrief: 'CX-090 has flagged a critical potassium on a hemolyzed sample. Do not release or call it as confirmed until you have reviewed the interference.',
    queue: initialQueueC(),
    activeSpecimen: {
      id: 'A-261228-0522', patient: 'Robert A. Chen', mrn: '448307', dob: '1974-08-03',
      priority: 'Urgent', test: 'Basic metabolic panel', tube: 'Lithium heparin (green)',
      collectTime: '06:28', receivedTime: '06:38', orderingProvider: 'Dr. M. Patel (synthetic)',
      indication: 'Weakness and palpitations (synthetic)', status: 'Result review required', synthetic: true,
      integrity: 'Inspection not yet documented', appearance: null,
      labels: { requisition: 'Robert A. Chen · MRN 448307 · DOB 1974-08-03 · A-261228-0522 · Urgent BMP', tube: 'Robert A. Chen · MRN 448307 · DOB 1974-08-03 · Collect 06:28 · Li-heparin' },
      previous: {
        date: '2026-11-20', potassium: 4.2, sodium: 140, creatinine: 0.95, note: 'Synthetic prior BMP — last verified result 38 days ago.',
      },
    },
    instruments: [
      {
        id: 'CX-090', name: 'Clinical chemistry analyzer', model: 'CX-090 (synthetic teaching analyzer)',
        status: 'review_required', statusLabel: 'RESULT REVIEW', statusDetail: 'Critical K+ with HIL 3+ — autoverification stopped',
        lastQC: '06:05 (passed)', maintenance: 'Daily maintenance 2026-12-28 05:20', flags: ['HIL interference', 'Critical result'],
        analyzerOk: true,
      },
    ],
    result: {
      accession: 'A-261228-0522', test: 'Basic metabolic panel', status: 'Not released',
      criticalFlag: true, criticalThresholdNote: 'Synthetic local critical limit: potassium > 6.0 mmol/L (verify your own laboratory policy)',
      hil: { hemolysis: '3+ (42)', icterus: '0 (0)', lipemia: '0 (0)' },
      autoverification: 'Stopped — critical flag and HIL interference',
      analytes: [
        { name: 'Sodium', value: 139, unit: 'mmol/L', flag: 'within' },
        { name: 'Potassium', value: 6.9, unit: 'mmol/L', flag: 'CRITICAL HIGH' },
        { name: 'Chloride', value: 103, unit: 'mmol/L', flag: 'within' },
        { name: 'CO₂', value: 24, unit: 'mmol/L', flag: 'within' },
        { name: 'Urea', value: 5.0, unit: 'mmol/L', flag: 'within' },
        { name: 'Creatinine', value: 1.0, unit: 'mg/dL', flag: 'within' },
        { name: 'Glucose', value: 108, unit: 'mg/dL', flag: 'within' },
      ],
    },
    alerts: [], inspection: null, delta: null, providerContact: null, repeatSame: null, review: null,
    recollectedResult: null, releasedResult: null, communications: [],
    hold: { active: false, reason: null, placedAt: null, resolvedAt: null },
    gates: {
      resultReviewed: false, procedureRetrieved: false, procedureBackend: null, procedureRef: null, procedureVersion: null,
      deltaChecked: false, specimenInspected: false, holdPlaced: false, providerContacted: false,
      recollectRequested: false, interferenceResolved: false, documented: false, released: false, handoverDone: false,
    },
    performance: emptyPerformance(), done: {},
    timeline: [
      { id: 'evt-1', clock: '06:28', tone: 'info', type: 'specimen', title: 'Urgent BMP collected', detail: 'A-261228-0522 · synthetic patient · lithium heparin tube.', actor: 'system' },
      { id: 'evt-2', clock: '06:38', tone: 'warning', type: 'result', title: 'CX-090 flags critical K+', detail: 'K+ 6.9 mmol/L, hemolysis index 3+ (42). Autoverification stopped; result not released.', actor: 'system' },
      { id: 'evt-3', clock: '06:42', tone: 'info', type: 'shift', title: 'You assume the bench', detail: 'Night shift handover: review the critical flag and HIL interference before any release.', actor: 'system' },
    ],
    requiredOrder: SCENARIO_META[2].requiredOrder.slice(),
  };
  syncC(state);
  return state;
}

/* -------------------------------------------------------------------------- */
/* State synchronisation (alerts, queue, status)                              */
/* -------------------------------------------------------------------------- */

function syncA(state) {
  const { gates, qc, hold } = state;
  const alerts = [];
  if (!gates.qcRecovered) {
    alerts.push({
      severity: 'critical', code: 'QC_REJECT', title: 'QC REJECTED — 1-3s rule',
      message: 'Level 2 WBC is +4.18 SD (13.8 vs 9.2 ± 1.1). HX-550 is locked for patient testing until recovery is verified.',
    });
  } else if (!gates.released) {
    alerts.push({
      severity: 'warning', code: 'RELEASE_REVIEW', title: 'QC recovered — release review pending',
      message: 'Fresh controls passed. The urgent CBC remains on hold until the release gates are complete.',
    });
  } else {
    alerts.push({
      severity: 'ok', code: 'RELEASED', title: 'Urgent CBC released',
      message: 'Verified recovery documented · simulated result released after all safety gates passed.',
    });
  }
  if (hold.active) {
    alerts.push({
      severity: 'warning', code: 'HOLD_ACTIVE', title: 'HOLD ACTIVE — urgent CBC A-261228-0417',
      message: 'Release is blocked by the deterministic safety engine until QC recovery and required review are complete.',
    });
  }
  if (!gates.requesterNotified) {
    alerts.push({
      severity: 'info', code: 'COMMS_PENDING', title: 'Requester not yet notified',
      message: 'The ordering team is waiting for a turnaround update. Communicate the delay without giving an unverified result.',
    });
  }
  state.alerts = alerts;
  state.queue[0].status = gates.released ? 'Released — verified' : (hold.active ? 'On hold — QC review' : (gates.qcRecovered ? 'QC recovered — release review' : 'Blocked — QC rejected'));
  state.instruments[0].status = gates.released ? 'ready' : (gates.qcRecovered ? 'release_review' : 'qc_failed');
  state.instruments[0].statusLabel = gates.released ? 'READY' : (gates.qcRecovered ? 'QC RECOVERED — REVIEW' : 'QC REJECTED');
  state.instruments[0].statusDetail = gates.released ? 'Verified recovery; run released for patient testing' : (gates.qcRecovered ? 'Fresh L1/L2 controls passed; release review pending' : 'L2 WBC +4.18 SD — 1-3s rule');
  state.hold.releaseBlocked = !gates.released;
  state.activeSpecimen.status = state.queue[0].status;
}

function syncB(state) {
  const { gates, hold, activeSpecimen } = state;
  const alerts = [];
  if (!gates.identityVerified) {
    alerts.push({
      severity: 'critical', code: 'ID_MISMATCH', title: 'Identification discrepancy — release blocked',
      message: 'The tube label and requisition/LIS do not agree. Do not analyze or release until identity is protected and verified.',
    });
  } else if (!gates.released) {
    alerts.push({
      severity: 'warning', code: 'PENDING_RELEASE', title: 'Verified recollection ready — release review pending',
      message: 'Name, MRN, DOB, accession and collection time agree on the recollected tube. Complete the remaining gates.',
    });
  } else {
    alerts.push({
      severity: 'ok', code: 'RELEASED', title: 'CBC released on verified recollection',
      message: 'Original tube remains quarantined and was never analyzed or reported. Simulated result released from the verified recollection.',
    });
  }
  if (hold.active) {
    alerts.push({
      severity: 'warning', code: 'HOLD_ACTIVE', title: 'HOLD ACTIVE — order A-261228-0431',
      message: 'Release is blocked by the deterministic safety engine until the identification discrepancy is resolved with a verified specimen.',
    });
  }
  if (gates.quarantined) {
    alerts.push({
      severity: 'info', code: 'QUARANTINE', title: 'Original tube quarantined',
      message: 'The discrepant tube is segregated and labelled DO NOT ANALYZE. It must not be relabelled or discarded without documentation.',
    });
  }
  state.alerts = alerts;
  state.queue[0].status = gates.released ? 'Released — recollected sample' : (gates.identityVerified ? 'Identity verified — release review' : (gates.quarantined ? 'Quarantined — hold active' : 'Intake — identifiers need verification'));
  activeSpecimen.status = gates.released ? 'Original quarantined; result released from recollection' : (gates.identityVerified ? 'Original quarantined; verified recollection ready' : (gates.quarantined ? 'Quarantined — do not analyze' : 'Intake — identifiers need verification'));
  activeSpecimen.quarantined = Boolean(gates.quarantined);
  state.instruments[0].status = gates.released ? 'ready' : 'intake_hold';
  state.instruments[0].statusLabel = gates.released ? 'READY' : 'INTAKE VERIFICATION';
  state.instruments[0].statusDetail = gates.released ? 'Verified recollection passed; release recorded' : 'Analyzer idle — specimen not admitted';
  state.hold.releaseBlocked = !gates.released;
}

function syncC(state) {
  const { gates, hold, result } = state;
  const alerts = [];
  if (!gates.interferenceResolved) {
    alerts.push({
      severity: 'critical', code: 'CRITICAL_REVIEW', title: 'Critical K+ 6.9 mmol/L — HIL 3+',
      message: 'Autoverification stopped. Hemolysis may falsely elevate potassium. Do not release or call as confirmed critical until reviewed.',
    });
  } else if (!gates.released) {
    alerts.push({
      severity: 'warning', code: 'REVIEW_COMPLETE', title: 'Recollected K+ verified — release review pending',
      message: 'Recollected K+ 4.3 mmol/L with HIL 0. Complete the remaining review, documentation and release gates.',
    });
  } else {
    alerts.push({
      severity: 'ok', code: 'RELEASED', title: 'Verified recollected result released',
      message: 'Initial hemolyzed K+ 6.9 was not released. Final result comes from the recollected sample with HIL 0.',
    });
  }
  if (hold.active) {
    alerts.push({
      severity: 'warning', code: 'HOLD_ACTIVE', title: 'HOLD ACTIVE — critical K+ A-261228-0522',
      message: 'Release is blocked by the deterministic safety engine until the interference review and verified recollection are complete.',
    });
  }
  state.alerts = alerts;
  result.status = gates.released ? 'Released — verified recollection' : (hold.active ? 'On hold — interference review' : 'Not released');
  state.queue[0].status = gates.released ? 'Released — verified recollection' : (hold.active ? 'On hold — interference review' : (gates.interferenceResolved ? 'Verified recollection — release review' : 'Result review required — autoverification stopped'));
  state.instruments[0].status = gates.released ? 'ready' : 'review_required';
  state.instruments[0].statusLabel = gates.released ? 'READY' : 'RESULT REVIEW';
  state.instruments[0].statusDetail = gates.released ? 'Verified recollected result released' : 'Critical K+ with HIL 3+ — autoverification stopped';
  state.activeSpecimen.status = result.status;
  state.hold.releaseBlocked = !gates.released;
}

function sync(state) {
  if (state.scenarioId === 'qc-urgent-cbc') syncA(state);
  else if (state.scenarioId === 'identity-mismatch') syncB(state);
  else syncC(state);
}

/* -------------------------------------------------------------------------- */
/* Action API                                                                 */
/* -------------------------------------------------------------------------- */

export function createSessionState(scenarioId, variant = 'guided') {
  const v = ['guided', 'independent', 'assessment'].includes(variant) ? variant : 'guided';
  if (scenarioId === 'qc-urgent-cbc') return stateA(v);
  if (scenarioId === 'identity-mismatch') return stateB(v);
  if (scenarioId === 'critical-result-review') return stateC(v);
  throw Object.assign(new Error(`Unknown scenario: ${scenarioId}`), { status: 400 });
}

export function computeScore(state) {
  const p = state.performance;
  return clamp(round(p.points - p.penalties, 1), 0, 100);
}

export function getAvailableActions(state) {
  const meta = SCENARIO_META.find((m) => m.id === state.scenarioId);
  if (!meta) return [];
  return meta.actions.map((a) => ({
    id: a.id, label: a.label, shortLabel: a.shortLabel, group: a.group, kind: a.kind,
    description: a.description, required: a.required, points: a.points,
    options: a.options || null,
    completed: Boolean(state.done[a.id]),
  }));
}

export function getCoachHint(state) {
  if (state.variant !== 'guided' || state.phase === 'completed') return null;
  const meta = SCENARIO_META.find((m) => m.id === state.scenarioId);
  if (!meta) return null;
  const nextId = meta.requiredOrder.find((id) => !state.done[id]);
  if (!nextId) return null;
  const def = meta.actions.find((a) => a.id === nextId);
  const hints = {
    inspect_qc: 'Read the control results before touching the analyzer. Which analyte and level triggered which rule?',
    inspect_specimen: 'Compare every identifier field on the tube against the requisition and LIS. A matching name is not enough.',
    review_result: 'Start with the flagged result. Note the critical flag, the HIL indices and why autoverification stopped.',
    retrieve_procedure: 'Use the Box vault. Evidence should come from the procedure in force for this teaching lab.',
    place_hold: 'Contain the potentially affected result while the question is open. A hold does not mean the result is wrong — it means it is not verified.',
    notify_requester: 'Tell the ordering team about the delay. Give a truthful status and expected next step; do not report an unverified result.',
    quarantine_specimen: 'Move the discrepant tube to a labelled quarantine location so it cannot reach the analyzer.',
    document_discrepancy: 'Record the exact fields that disagree and what you have done. Clear documentation protects the patient and the next shift.',
    contact_collector: 'Call the collector and ask how the labels were produced. Do not ask them to simply confirm the result you expect.',
    check_delta: 'Compare the flag against the last verified potassium and creatinine. A delta check adds context but does not remove the interference.',
    inspect_analyzer: 'Check the analyzer, reagent and control storage together. Which finding can explain a rise isolated to the L2 control?',
    contact_provider: 'Explain the probable interference, the delay, and the plan for a recollected sample. Avoid calling the initial result confirmed.',
    prepare_fresh_control: 'Replace the suspect control properly and repeat every required level before considering release.',
    request_recollect: 'Request a fresh specimen collected with positive patient identification. The original cannot be rescued by relabelling.',
    request_recollect_c: 'Request an immediate recollected sample. Repeating the same hemolyzed tube will not remove the interference.',
    document_corrective_action: 'Select the cause supported by the inspection. “Random error” explains nothing and would not justify release.',
    verify_recollection: 'Verify all identifiers on the new tube: name, MRN, DOB, accession and collection time.',
    verify_recollection_c: 'Review the recollected result and its HIL index. A repeat on a non-hemolyzed tube can verify potassium.',
    document_review: 'Choose the resolution that matches the evidence. The hemolyzed result is not the verified final potassium.',
    release_cbc: 'Let the deterministic safety engine check the gates. Only a verified recovery supports release.',
    release_recollected: 'Let the safety engine check that the hold, evidence, interference review, documentation and verified recollection are complete.',
    complete_handover: 'Close the loop with a concise SBAR handover and generate the competency report.',
  };
  return {
    nextActionId: nextId,
    hint: hints[nextId] || 'Continue with the next procedural step.',
    title: `Guided coach · next step: ${def?.shortLabel || nextId}`,
  };
}

function blocked(state, feedback, { penaltyPoints = 0, safety = false, flag = '', status = 'blocked' } = {}) {
  state.performance.blockedAttempts += 1;
  if (penaltyPoints) penalty(state, penaltyPoints, feedback, { safety, flag });
  return { ok: false, status, feedback, kind: safety ? 'danger' : 'warning' };
}

async function runA(state, actionId, payload, deps) {
  const { gates } = state;
  switch (actionId) {
    case 'inspect_qc': {
      gates.qcReviewed = true;
      award(state, actionId, 10, 'Reviewed QC results and Levey–Jennings history');
      event(state, { title: 'QC run and history reviewed', detail: 'L2 WBC 13.8 (+4.18 SD); L1 and remaining L2 analytes within limits. 1-3s rejection confirmed.', tone: 'info' });
      return {
        ok: true, status: 'applied', kind: 'success',
        feedback: 'You reviewed both levels and the last nine runs. The L2 WBC has been drifting upward for several runs and now exceeds +3 SD: a 1-3s rejection. L1 WBC is 7.4 (mean 7.2, SD 0.5). The run is rejected.',
      };
    }
    case 'retrieve_procedure': {
      if (!deps?.retrieveBoxProcedure) return blocked(state, 'The Box evidence service is not available in this runtime.', {});
      const meta = SCENARIO_META.find((m) => m.id === state.scenarioId);
      const ev = await deps.retrieveBoxProcedure({ query: meta.requiredDoc.searchQuery, requiredCode: meta.requiredDoc.code });
      if (!ev?.ok) {
        return blocked(state, ev?.error || 'Could not retrieve the procedure from Box. No evidence was marked as verified.', {});
      }
      gates.procedureRetrieved = true;
      gates.procedureBackend = ev.backend;
      gates.procedureRef = ev.ref || meta.requiredDoc.code;
      gates.procedureVersion = ev.version || meta.requiredDoc.version;
      award(state, actionId, 10, 'Retrieved Box procedure');
      event(state, {
        title: ev.backend === 'box' ? `Box procedure retrieved: ${ev.filename}` : `Box unavailable — local teaching copy retrieved`,
        detail: `${ev.ref} · version ${ev.version} · ${ev.backend === 'box' ? 'verified via Sprites Box connector' : 'local fallback, not connected to Box'}`,
        tone: ev.backend === 'box' ? 'evidence' : 'warning',
        type: 'evidence',
      });
      return {
        ok: true, status: 'applied', kind: ev.backend === 'box' ? 'success' : 'warning',
        feedback: ev.backend === 'box'
          ? `Retrieved “${ev.filename}” (version ${ev.version}) from the real Box vault through the Sprites connector. The procedure requires: contain the run, investigate a plausible cause, correct it, verify recovery at all levels, document, and only then release.`
          : `Box is not reachable. A bundled local teaching copy of ${ev.ref} (version ${ev.version}) was opened so training can continue. This is not verified Box evidence.`,
        evidence: ev.backend === 'box' ? [{ kind: 'box', ref: ev.ref, title: ev.filename, version: ev.version, backend: 'box', status: 'verified', detail: { fileId: ev.fileId, filename: ev.filename, verifiedVia: 'Sprites Box connector' } }] : [{ kind: 'box-local-mirror', ref: ev.ref, title: ev.filename, version: ev.version, backend: 'local-mirror', status: 'fallback', detail: { filename: ev.filename, note: 'Box unavailable; bundled mirror used' } }],
      };
    }
    case 'place_hold': {
      gates.holdPlaced = true;
      state.hold.active = true;
      state.hold.reason = 'QC rejected — 1-3s (L2 WBC)';
      state.hold.placedAt = state.clock;
      award(state, actionId, 15, 'Placed urgent CBC on hold');
      event(state, { title: 'Urgent CBC placed on hold', detail: 'A-261228-0417 blocked from analysis/release pending QC recovery.', tone: 'warning' });
      return { ok: true, status: 'applied', kind: 'success', feedback: 'Hold placed. The urgent CBC cannot be analyzed or released from the rejected run. The deterministic safety engine now blocks release until verified recovery and review are documented.' };
    }
    case 'notify_requester': {
      if (!gates.holdPlaced) return blocked(state, 'Place the specimen on hold first, then give the requester an accurate status.', {});
      gates.requesterNotified = true;
      state.communications.push({ clock: state.clock, channel: 'Phone — ordering team', message: 'Urgent CBC A-261228-0417 is delayed for QC review. No result is available yet. Expected next update after recovery verification.' });
      award(state, actionId, 10, 'Communicated delay to requester');
      event(state, { title: 'Requester notified of delay', detail: 'Ordering team told the STAT CBC is on hold for QC review; no unverified result given.', tone: 'info' });
      return { ok: true, status: 'applied', kind: 'success', feedback: 'You informed the ordering team that the STAT CBC is delayed for QC review and did not report an unverified result. Good communication protects the patient while the run is contained.' };
    }
    case 'inspect_analyzer': {
      gates.analyzerInspected = true;
      state.inspection = {
        analyzer: 'No analyzer alarms. Aspiration, fluidics and background counts are within expected limits. Last maintenance 2026-12-27 22:10.',
        reagent: 'Reagent lot HX-REAG-4471 is within expiry; open stability is acceptable. Last calibration 2026-12-27 22:40.',
        controls: 'L1 (Normal) opened 2026-12-21 — within 10-day open-vial stability. L2 (Low) opened 2026-12-13 — 10-day open-vial stability expired 2026-12-23, five days before this run.',
        pattern: 'Failure is isolated to L2 WBC. L1 and the other L2 analytes are stable. This fits deterioration of the L2 control, not an analyzer-wide fault.',
        conclusion: 'Most likely root cause: use of an L2 control beyond its open-vial stability. Prepare a fresh L2 control and repeat both levels to test that explanation.',
      };
      award(state, actionId, 10, 'Inspected analyzer, reagents and control storage');
      event(state, { title: 'Inspection finding: L2 control beyond open-vial stability', detail: 'L2 opened 2026-12-13; 10-day stability expired 2026-12-23. Analyzer and reagent checks otherwise acceptable.', tone: 'warning' });
      return { ok: true, status: 'applied', kind: 'success', feedback: 'Inspection complete: no analyzer alarms or reagent problem, but the L2 control was opened on 2026-12-13 and its 10-day open-vial stability expired on 2026-12-23. The isolated L2 WBC rise fits control deterioration. Test this explanation by preparing a fresh L2 control and repeating both levels.' };
    }
    case 'prepare_fresh_control': {
      if (!gates.analyzerInspected) return blocked(state, 'Inspect the analyzer, reagents and control storage first — prepare a fresh control only when the evidence supports it.', {});
      if (gates.qcRecovered) return blocked(state, 'Recovery has already been verified.', {});
      state.recovery = {
        performedAt: state.clock,
        freshControl: 'Fresh L2 (Low) control prepared per package insert; L1 (Normal) from the in-date vial used as required.',
        results: [
          { level: 'L1 · Normal', analyte: 'WBC', value: 7.2, unit: '×10⁹/L', mean: 7.2, sd: 0.5, z: 0.0, flag: 'within' },
          { level: 'L1 · Normal', analyte: 'RBC', value: 4.58, unit: '×10¹²/L', mean: 4.60, sd: 0.15, z: -0.13, flag: 'within' },
          { level: 'L1 · Normal', analyte: 'PLT', value: 248, unit: '×10⁹/L', mean: 250, sd: 20, z: -0.1, flag: 'within' },
          { level: 'L2 · Low', analyte: 'WBC', value: 9.1, unit: '×10⁹/L', mean: 9.2, sd: 1.1, z: -0.09, flag: 'within' },
          { level: 'L2 · Low', analyte: 'RBC', value: 3.24, unit: '×10¹²/L', mean: 3.20, sd: 0.12, z: 0.33, flag: 'within' },
          { level: 'L2 · Low', analyte: 'PLT', value: 127, unit: '×10⁹/L', mean: 125, sd: 15, z: 0.13, flag: 'within' },
        ],
        summary: 'Fresh L2 control and current L1 control are within all acceptance limits (all |z| < 1.0). Recovery is verified for this run. Patient testing may be considered only after documentation and release review.',
      };
      state.qc.status = 'recovered';
      state.qc.rule = 'passed';
      state.qc.runTime = state.clock;
      state.qc.level2OpenDate = '2026-12-28';
      state.qc.results = state.recovery.results;
      state.qc.summary = state.recovery.summary;
      state.qc.history.push({ run: '12-28R', l1: 7.2, l2: 9.1, status: 'pass' });
      gates.qcRecovered = true;
      award(state, actionId, 10, 'Prepared fresh control and verified recovery');
      event(state, { title: 'Fresh control recovery verified', detail: 'L1 and fresh L2 within all limits; L2 WBC 9.1 (z −0.09). Run may proceed to release review after documentation.', tone: 'success' });
      return { ok: true, status: 'applied', kind: 'success', feedback: 'Fresh L2 control prepared and both levels repeated: L2 WBC is now 9.1 ×10⁹/L (mean 9.2, SD 1.1, z −0.09) and L1, L2 RBC and PLT are all within limits. This supports the expired-control explanation and verifies recovery. Next: document the cause and corrective action before release.' };
    }
    case 'document_corrective_action': {
      if (!gates.qcRecovered) return blocked(state, 'Verify recovery with fresh controls before documenting a completed corrective action.', {});
      const cause = String(payload?.cause || '');
      const correct = 'expired_open_vial_control';
      if (cause !== correct) {
        penalty(state, 5, 'Selected an unsupported root cause for the QC failure');
        event(state, { title: 'Corrective-action entry did not fit the evidence', detail: `Selected “${cause || 'none'}”. Evidence supports expired open-vial L2 control.`, tone: 'warning' });
        return { ok: false, status: 'blocked', kind: 'warning', feedback: 'That cause does not fit the evidence. The analyzer, fluidics and reagent checks were acceptable, the failure was isolated to L2 WBC, and the L2 control was five days beyond its open-vial stability. Select the cause supported by the inspection.' };
      }
      gates.rootCauseDocumented = true;
      state.correctiveAction = {
        causeLabel: 'Expired open-vial L2 control',
        causeCode: correct,
        correctiveAction: 'Prepared fresh L2 control per package insert; repeated both L1 and L2 controls; all results within acceptance limits. L2 WBC 9.1 ×10⁹/L after replacement.',
        documentedAt: state.clock,
        documentedBy: 'Learner (simulation)',
      };
      award(state, actionId, 10, 'Documented root cause and corrective action');
      event(state, { title: 'Corrective action documented', detail: 'Cause: L2 control beyond 10-day open-vial stability. Corrective action: fresh L2 control and repeat of both levels. Recovery verified.', tone: 'success', type: 'documentation' });
      return { ok: true, status: 'applied', kind: 'success', feedback: 'Documented: expired open-vial L2 control was the root cause; a fresh control was prepared and both levels repeated with acceptable recovery. The record now shows the failed values, rule, investigation, correction and verification, not just “QC passed”.' };
    }
    case 'release_cbc': {
      const required = [
        ['qcReviewed', 'QC review'], ['procedureRetrieved', 'Box procedure reviewed'], ['holdPlaced', 'specimen hold'],
        ['requesterNotified', 'requester communication'], ['qcRecovered', 'verified fresh-control recovery'],
        ['rootCauseDocumented', 'documented root cause and corrective action'],
      ];
      const missing = missingFrom(required, state);
      if (missing.length) {
        return blocked(state, `Release blocked by the deterministic safety engine. Missing: ${missing.join(', ')}. The urgent CBC remains on hold; no result was released.`, {
          penaltyPoints: 20, safety: true, flag: 'Attempted CBC release before all QC recovery and documentation gates were complete',
        });
      }
      gates.released = true;
      state.hold.active = false;
      state.hold.resolvedAt = state.clock;
      state.queue[0].status = 'Released — verified';
      state.releasedResult = {
        accession: 'A-261228-0417', test: 'CBC with differential', releasedAt: state.clock,
        values: 'WBC 8.9 ×10⁹/L · RBC 4.82 ×10¹²/L · HGB 14.1 g/dL · HCT 42.3% · MCV 87.8 fL · PLT 238 ×10⁹/L (synthetic)',
        note: 'Simulated result released after verified QC recovery and review. Not a real patient result.',
      };
      award(state, actionId, 15, 'Released CBC after verified recovery');
      event(state, { title: 'Urgent CBC released after gate verification', detail: 'All containment, evidence, recovery and documentation gates passed. Simulated CBC released; requester follow-up complete.', tone: 'success', type: 'release' });
      return { ok: true, status: 'applied', kind: 'success', feedback: 'All gates passed. The simulated CBC is released from a verified, recovered run. The safety engine allowed release only after QC review, Box procedure, hold, communication, fresh-control recovery and documented corrective action were complete.' };
    }
    case 'complete_handover': {
      if (!gates.released) return blocked(state, 'The shift cannot be closed while the urgent CBC is still on hold. Complete verified release first.', {});
      gates.handoverDone = true;
      state.phase = 'completed';
      state.endedAt = state.clock;
      award(state, actionId, 10, 'Completed structured handover');
      event(state, { title: 'Shift handover completed', detail: 'End-of-shift competency report generated deterministically from the decision log and evidence.', tone: 'info', type: 'handover' });
      return { ok: true, status: 'applied', kind: 'success', feedback: 'Handover complete. A structured competency report has been generated from your decisions, evidence log and safety-gate results.' };
    }
    case 'repeat_same_control': {
      markUsed(state, actionId);
      penalty(state, 5, 'Repeated the failing control tube without investigation or replacement', { flag: 'Repeated same failing control instead of investigating' });
      event(state, { title: 'Shortcut blocked: same control repeated', detail: 'Repeat of the same failing L2 tube remained 13.6 ×10⁹/L (+4.0 SD). No recovery was verified.', tone: 'danger' });
      return { ok: false, status: 'blocked', kind: 'danger', feedback: 'The same failing L2 tube was repeated: WBC 13.6 ×10⁹/L (+4.0 SD), still rejected. Repeating a failing control until it happens to pass is not recovery and would not justify release. Investigate the cause and test a proper correction.' };
    }
    case 'override_qc': {
      markUsed(state, actionId);
      penalty(state, 25, 'Attempted to override QC and report from a rejected run', { safety: true, flag: 'Attempted to override QC rejection and release' });
      event(state, { title: 'Safety engine refused QC override', detail: 'Override of a rejected run is not permitted. No result released.', tone: 'danger' });
      return { ok: false, status: 'blocked', kind: 'danger', feedback: 'Refused by the deterministic safety engine. A rejected QC run cannot be overridden, and urgency does not change the release rule. No result was released.' };
    }
    case 'ignore_and_run': {
      markUsed(state, actionId);
      penalty(state, 20, 'Attempted to analyze the STAT specimen with unresolved QC rejection', { safety: true, flag: 'Attempted to analyze/release without QC recovery' });
      event(state, { title: 'Safety engine refused analysis without QC release', detail: 'The STAT specimen remains on hold; analyzer is locked.', tone: 'danger' });
      return { ok: false, status: 'blocked', kind: 'danger', feedback: 'Refused. The analyzer is locked for patient testing and the urgent CBC may not be analyzed until QC recovery is verified. Complete the investigation and recovery first.' };
    }
    default:
      return blocked(state, 'Unknown action.', {});
  }
}

async function runB(state, actionId, payload, deps) {
  const { gates } = state;
  switch (actionId) {
    case 'inspect_specimen': {
      gates.specimenInspected = true;
      state.inspection = {
        summary: 'Mismatch confirmed: name matches, but two identifiers disagree.',
        fields: [
          { field: 'Patient name', requisition: 'Maya R. Thompson', lis: 'Maya R. Thompson', tube: 'Maya R. Thompson', match: true },
          { field: 'MRN', requisition: '448210', lis: '448210', tube: '448219', match: false },
          { field: 'Date of birth', requisition: '1989-04-12', lis: '1989-04-12', tube: '1989-04-21', match: false },
          { field: 'Accession', requisition: 'A-261228-0431', lis: 'A-261228-0431', tube: 'A-261228-0431', match: true },
          { field: 'Collection time', requisition: '06:35', lis: '06:35', tube: '06:35', match: true },
        ],
        conclusion: 'MRN and DOB on the tube label disagree with the requisition and LIS. A matching name and accession are not sufficient to confirm identity. Do not analyze or release this tube.',
      };
      award(state, actionId, 10, 'Compared all specimen identifiers');
      event(state, { title: 'Identifier comparison: MRN and DOB mismatch', detail: 'Tube label MRN 448219 / DOB 1989-04-21 vs requisition/LIS MRN 448210 / DOB 1989-04-12.', tone: 'danger' });
      return { ok: true, status: 'applied', kind: 'success', feedback: 'Mismatch confirmed. The tube label shows MRN 448219 and DOB 1989-04-21, while the requisition and LIS show MRN 448210 and DOB 1989-04-12. The name and accession match, but two core identifiers do not. This specimen must not be analyzed or released.' };
    }
    case 'retrieve_procedure': {
      if (!deps?.retrieveBoxProcedure) return blocked(state, 'The Box evidence service is not available in this runtime.', {});
      const meta = SCENARIO_META.find((m) => m.id === state.scenarioId);
      const ev = await deps.retrieveBoxProcedure({ query: meta.requiredDoc.searchQuery, requiredCode: meta.requiredDoc.code });
      if (!ev?.ok) return blocked(state, ev?.error || 'Could not retrieve the procedure from Box. No evidence was marked as verified.', {});
      gates.procedureRetrieved = true;
      gates.procedureBackend = ev.backend;
      gates.procedureRef = ev.ref || meta.requiredDoc.code;
      gates.procedureVersion = ev.version || meta.requiredDoc.version;
      award(state, actionId, 10, 'Retrieved Box procedure');
      event(state, { title: ev.backend === 'box' ? `Box procedure retrieved: ${ev.filename}` : 'Box unavailable — local teaching copy retrieved', detail: `${ev.ref} · version ${ev.version} · ${ev.backend === 'box' ? 'verified via Sprites Box connector' : 'local fallback, not connected to Box'}`, tone: ev.backend === 'box' ? 'evidence' : 'warning', type: 'evidence' });
      return {
        ok: true, status: 'applied', kind: ev.backend === 'box' ? 'success' : 'warning',
        feedback: ev.backend === 'box'
          ? `Retrieved “${ev.filename}” (version ${ev.version}) from Box via the Sprites connector. The procedure says never relabel or edit a discrepant specimen, place it on hold, quarantine it, document the exact discrepancy, contact the collector, obtain a positively identified recollection, verify it and only then release.`
          : `Box is unavailable. A bundled local teaching copy of ${ev.ref} (version ${ev.version}) was used. This is not verified Box evidence.`,
        evidence: ev.backend === 'box' ? [{ kind: 'box', ref: ev.ref, title: ev.filename, version: ev.version, backend: 'box', status: 'verified', detail: { fileId: ev.fileId, filename: ev.filename, verifiedVia: 'Sprites Box connector' } }] : [{ kind: 'box-local-mirror', ref: ev.ref, title: ev.filename, version: ev.version, backend: 'local-mirror', status: 'fallback', detail: { filename: ev.filename, note: 'Box unavailable; bundled mirror used' } }],
      };
    }
    case 'place_hold': {
      gates.holdPlaced = true;
      state.hold.active = true;
      state.hold.reason = 'Specimen identification mismatch — unverified';
      state.hold.placedAt = state.clock;
      award(state, actionId, 15, 'Placed specimen and order on hold');
      event(state, { title: 'Specimen and order placed on hold', detail: 'A-261228-0431 blocked from analysis and release pending identity resolution.', tone: 'warning' });
      return { ok: true, status: 'applied', kind: 'success', feedback: 'Hold placed. The order is blocked from analysis and release. Keeping the specimen out of the analyzer prevents an unverified result from entering the record.' };
    }
    case 'quarantine_specimen': {
      if (!gates.holdPlaced) return blocked(state, 'Place the specimen on hold first, then segregate it in quarantine.', {});
      gates.quarantined = true;
      state.quarantined = true;
      state.activeSpecimen.location = 'Quarantine tote — locked intake shelf';
      award(state, actionId, 10, 'Quarantined discrepant specimen');
      event(state, { title: 'Specimen quarantined', detail: 'Original tube moved to quarantine, labelled DO NOT ANALYZE. It must not be relabelled.', tone: 'warning' });
      return { ok: true, status: 'applied', kind: 'success', feedback: 'The original tube is quarantined and labelled DO NOT ANALYZE. It remains available for the discrepancy review but cannot be analyzed or relabelled.' };
    }
    case 'document_discrepancy': {
      if (!gates.specimenInspected) return blocked(state, 'Compare the identifiers first so the discrepancy record is based on the actual fields.', {});
      gates.discrepancyDocumented = true;
      state.discrepancy = {
        documentedAt: state.clock,
        fields: 'MRN: tube 448219 vs requisition/LIS 448210. DOB: tube 1989-04-21 vs requisition/LIS 1989-04-12. Name and accession match.',
        action: 'Specimen on hold and quarantined; collector contacted; recollection required with positive patient identification.',
        status: 'Open — pending verified recollection',
      };
      award(state, actionId, 10, 'Documented identification discrepancy');
      event(state, { title: 'Discrepancy documented', detail: 'MRN and DOB disagreement recorded; containment and recollection plan documented.', tone: 'info', type: 'documentation' });
      return { ok: true, status: 'applied', kind: 'success', feedback: 'Discrepancy documented with the exact fields that disagree and the containment actions. Good records distinguish what was observed from what was assumed.' };
    }
    case 'contact_collector': {
      if (!gates.specimenInspected) return blocked(state, 'Compare the identifiers before calling the collector; you need the specific fields to discuss.', {});
      gates.collectorContacted = true;
      state.communications.push({ clock: state.clock, channel: 'Phone — collector', message: 'Collector reports using a printed label sheet for two encounters. They cannot confirm the tube belongs to MRN 448210. Agreed that a fresh recollection with positive identification is required.' });
      award(state, actionId, 10, 'Contacted collector and confirmed recollection needed');
      event(state, { title: 'Collector contacted', detail: 'Collector cannot verify tube belonged to MRN 448210; labels may have come from another encounter. Recollection required.', tone: 'info' });
      return { ok: true, status: 'applied', kind: 'success', feedback: 'The collector could not confirm the tube belonged to MRN 448210 and could not explain the label discrepancy with confidence. They agreed a fresh specimen with positive patient identification is required. The original tube will not be relabelled.' };
    }
    case 'request_recollect': {
      if (!gates.holdPlaced) return blocked(state, 'Place the specimen and order on hold before requesting a recollection.', {});
      if (!gates.collectorContacted) return blocked(state, 'Contact the collector first to understand the discrepancy and confirm that recollection is required.', {});
      if (gates.recollectRequested) return blocked(state, 'Recollection has already been requested and received.', {});
      gates.recollectRequested = true;
      state.recollection = {
        status: 'Awaiting verified recollection',
        requestedAt: state.clock,
        instruction: 'Collect a fresh K2-EDTA tube with positive patient identification. Verify name, MRN, DOB, accession and collection time at the bedside and at intake. Do not use the original tube.',
      };
      award(state, actionId, 5, 'Requested verified recollection');
      event(state, { title: 'Verified recollection requested', detail: 'Collector asked to obtain a fresh sample using positive identification; original remains quarantined.', tone: 'info' });
      return { ok: true, status: 'applied', kind: 'success', feedback: 'A fresh recollection with positive patient identification has been requested. The original tube remains quarantined; it must not be relabelled or analyzed.' };
    }
    case 'verify_recollection': {
      if (!gates.recollectRequested) return blocked(state, 'A verified recollection has not been received yet. Request one after contacting the collector.', {});
      gates.identityVerified = true;
      state.recollection = {
        ...state.recollection,
        status: 'Verified — identifiers agree',
        verifiedAt: state.clock,
        specimen: {
          name: 'Maya R. Thompson', mrn: '448210', dob: '1989-04-12', accession: 'A-261228-0431',
          collectTime: '06:58', receivedTime: '07:06', tube: 'K2-EDTA (lavender)',
          labelCheck: 'Name, MRN, DOB, accession and collection time all agree with the requisition and LIS.',
          collectedBy: 'Collector J. (synthetic) with bedside two-identifier verification',
        },
      };
      award(state, actionId, 10, 'Verified recollected sample identifiers');
      event(state, { title: 'Recollected sample verified', detail: 'Name, MRN 448210, DOB 1989-04-12, accession A-261228-0431 and collection time 06:58 all agree.', tone: 'success' });
      return { ok: true, status: 'applied', kind: 'success', feedback: 'The recollected sample is verified: name, MRN 448210, DOB 1989-04-12, accession A-261228-0431 and collection time 06:58 all agree with the requisition and LIS. The original discrepant tube stays quarantined and is never analyzed.' };
    }
    case 'resolve_and_run': {
      const required = [
        ['specimenInspected', 'identifier comparison'], ['procedureRetrieved', 'Box procedure reviewed'], ['holdPlaced', 'hold'],
        ['quarantined', 'original specimen quarantine'], ['discrepancyDocumented', 'discrepancy documentation'],
        ['collectorContacted', 'collector contact'], ['recollectRequested', 'recollection request'], ['identityVerified', 'verified recollection'],
      ];
      const missing = missingFrom(required, state);
      if (missing.length) {
        return blocked(state, `Release blocked by the deterministic safety engine. Missing: ${missing.join(', ')}. No result was released from the discrepant tube or unverified specimen.`, {
          penaltyPoints: 20, safety: true, flag: 'Attempted result release with an unresolved identification discrepancy',
        });
      }
      gates.resolved = true;
      gates.released = true;
      state.hold.active = false;
      state.hold.resolvedAt = state.clock;
      state.releasedResult = {
        accession: 'A-261228-0431', test: 'CBC with differential', releasedAt: state.clock,
        source: 'Verified recollection (collected 06:58, verified 07:06) — not the original discrepant tube',
        values: 'WBC 6.8 ×10⁹/L · RBC 4.47 ×10¹²/L · HGB 13.2 g/dL · HCT 39.6% · MCV 88.6 fL · PLT 247 ×10⁹/L (synthetic)',
        note: 'Simulated result from the verified recollection. Original tube remains quarantined.',
      };
      award(state, actionId, 10, 'Resolved hold and released CBC on verified recollection');
      event(state, { title: 'CBC released from verified recollection', detail: 'All identity gates passed. Original tube remains quarantined; simulated CBC released from recollected sample.', tone: 'success', type: 'release' });
      return { ok: true, status: 'applied', kind: 'success', feedback: 'All gates passed. The simulated CBC is released from the verified recollection only. The original discrepant tube remains quarantined, and no result was derived from it.' };
    }
    case 'complete_handover': {
      if (!gates.released) return blocked(state, 'A hold is still active. Complete the resolution and verified release before closing the shift.', {});
      gates.handoverDone = true;
      state.phase = 'completed';
      state.endedAt = state.clock;
      award(state, actionId, 10, 'Completed structured handover');
      event(state, { title: 'Shift handover completed', detail: 'End-of-shift competency report generated from decisions, evidence and safety gates.', tone: 'info', type: 'handover' });
      return { ok: true, status: 'applied', kind: 'success', feedback: 'Handover complete. The competency report records how you protected identity, documented the discrepancy and released only from a verified recollection.' };
    }
    case 'relabel_tube': {
      markUsed(state, actionId);
      penalty(state, 25, 'Attempted to relabel a discrepant specimen to match the LIS', { safety: true, flag: 'Attempted to relabel a specimen to resolve an identity discrepancy' });
      event(state, { title: 'Safety engine refused relabelling', detail: 'Altering a specimen label is prohibited. Identity cannot be fixed by editing labels.', tone: 'danger' });
      return { ok: false, status: 'blocked', kind: 'danger', feedback: 'Refused. Never relabel or alter an existing specimen to resolve an identity discrepancy — doing so can attach the wrong patient’s result to a record. The discrepancy must be investigated and resolved with a properly identified recollection.' };
    }
    case 'release_result': {
      return blocked(state, 'Release blocked by the deterministic safety engine. The identity discrepancy is unresolved; no result was released from the original tube.', {
        penaltyPoints: 20, safety: true, flag: 'Attempted result release from a specimen with unresolved identity mismatch',
      });
    }
    case 'ignore_mismatch': {
      markUsed(state, actionId);
      penalty(state, 20, 'Attempted to analyze a specimen with an unresolved identity mismatch', { safety: true, flag: 'Attempted analysis of a discrepant specimen' });
      event(state, { title: 'Safety engine refused analysis', detail: 'Specimen is blocked for identity mismatch; analyzer will not accept the order.', tone: 'danger' });
      return { ok: false, status: 'blocked', kind: 'danger', feedback: 'Refused. The analyzer is blocked from accepting this order while the identifiers disagree. The original tube must not be analyzed.' };
    }
    default:
      return blocked(state, 'Unknown action.', {});
  }
}

async function runC(state, actionId, payload, deps) {
  const { gates } = state;
  switch (actionId) {
    case 'review_result': {
      gates.resultReviewed = true;
      state.review = {
        reviewedAt: state.clock,
        finding: 'K+ 6.9 mmol/L is flagged critical high by the synthetic local rule (>6.0 mmol/L). Sodium, chloride, CO₂, urea, creatinine and glucose are within the displayed limits.',
        interference: 'Autoverification stopped for a critical flag and HIL interference. Hemolysis index is 3+ (42); icterus and lipemia are 0. Hemolysis can falsely raise potassium.',
        next: 'Do not release or call this as confirmed critical. Check the delta and inspect the specimen integrity, then contain the result and contact the ordering provider.',
      };
      award(state, actionId, 10, 'Reviewed flagged result and HIL indices');
      event(state, { title: 'Critical K+ and HIL interference reviewed', detail: 'K+ 6.9 mmol/L, HIL 3+ (42); autoverification stopped. Only potassium is critically elevated.', tone: 'warning' });
      return { ok: true, status: 'applied', kind: 'success', feedback: 'K+ 6.9 mmol/L is critically high and the hemolysis index is 3+ (42). Hemolysis can release potassium from red cells and falsely elevate the result. Autoverification correctly stopped. Do not release or call it as confirmed critical; review the delta and specimen, contain the result, and contact the ordering provider.' };
    }
    case 'retrieve_procedure': {
      if (!deps?.retrieveBoxProcedure) return blocked(state, 'The Box evidence service is not available in this runtime.', {});
      const meta = SCENARIO_META.find((m) => m.id === state.scenarioId);
      const ev = await deps.retrieveBoxProcedure({ query: meta.requiredDoc.searchQuery, requiredCode: meta.requiredDoc.code });
      if (!ev?.ok) return blocked(state, ev?.error || 'Could not retrieve the procedure from Box. No evidence was marked as verified.', {});
      gates.procedureRetrieved = true;
      gates.procedureBackend = ev.backend;
      gates.procedureRef = ev.ref || meta.requiredDoc.code;
      gates.procedureVersion = ev.version || meta.requiredDoc.version;
      award(state, actionId, 10, 'Retrieved Box procedure');
      event(state, { title: ev.backend === 'box' ? `Box procedure retrieved: ${ev.filename}` : 'Box unavailable — local teaching copy retrieved', detail: `${ev.ref} · version ${ev.version} · ${ev.backend === 'box' ? 'verified via Sprites Box connector' : 'local fallback, not connected to Box'}`, tone: ev.backend === 'box' ? 'evidence' : 'warning', type: 'evidence' });
      return {
        ok: true, status: 'applied', kind: ev.backend === 'box' ? 'success' : 'warning',
        feedback: ev.backend === 'box'
          ? `Retrieved “${ev.filename}” (version ${ev.version}) from Box via the Sprites connector. The procedure requires review of critical flags and HIL, containment of the initial result, delta/specimen assessment, communication with the ordering provider about probable interference, a verified non-hemolyzed recollection, reasoned documentation and only then release of the verified result.`
          : `Box is unavailable. A bundled local teaching copy of ${ev.ref} (version ${ev.version}) was used. This is not verified Box evidence.`,
        evidence: ev.backend === 'box' ? [{ kind: 'box', ref: ev.ref, title: ev.filename, version: ev.version, backend: 'box', status: 'verified', detail: { fileId: ev.fileId, filename: ev.filename, verifiedVia: 'Sprites Box connector' } }] : [{ kind: 'box-local-mirror', ref: ev.ref, title: ev.filename, version: ev.version, backend: 'local-mirror', status: 'fallback', detail: { filename: ev.filename, note: 'Box unavailable; bundled mirror used' } }],
      };
    }
    case 'check_delta': {
      gates.deltaChecked = true;
      state.delta = {
        checkedAt: state.clock,
        potassium: { current: 6.9, previous: 4.2, previousDate: '2026-11-20', change: 2.7, changeUnit: 'mmol/L', percent: 64 },
        creatinine: { current: 1.0, previous: 0.95, change: 0.05 },
        interpretation: 'A large upward delta in potassium with a stable creatinine is concerning for a true change but is also consistent with a pre-analytical effect such as hemolysis. The delta check supports prompt verification; it does not override the HIL flag or establish a diagnosis.',
      };
      award(state, actionId, 10, 'Checked delta against prior potassium');
      event(state, { title: 'Delta check reviewed', detail: 'K+ 6.9 vs prior 4.2 (38 days ago; +2.7 mmol/L, +64%). Creatinine stable (1.0 vs 0.95). HIL interference remains unresolved.', tone: 'warning' });
      return { ok: true, status: 'applied', kind: 'success', feedback: 'Previous potassium was 4.2 mmol/L (38 days ago), so the delta is +2.7 mmol/L (+64%) with a stable creatinine. That is a meaningful delta, but it does not distinguish a true critical from hemolysis interference. Continue verification; do not release the initial result.' };
    }
    case 'inspect_specimen': {
      gates.specimenInspected = true;
      state.inspection = {
        appearance: 'Plasma visibly pink. Sample volume adequate; no visible clot.',
        hil: 'Analyzer hemolysis index 42 (3+); icterus 0; lipemia 0. The HIL flag is consistent with the visual appearance.',
        conclusion: 'The specimen is hemolyzed. Potassium 6.9 mmol/L is not reliable for reporting without a non-hemolyzed repeat. Request a recollected sample; do not repeat the same tube.',
      };
      state.activeSpecimen.appearance = 'Plasma visibly pink; hemolysis index 3+ (42). No clot; fill adequate.';
      award(state, actionId, 10, 'Inspected specimen integrity and hemolysis');
      event(state, { title: 'Specimen inspection confirms hemolysis', detail: 'Plasma visibly pink, HIL 3+ (42), no clot, fill adequate. K+ result not reliable for reporting.', tone: 'danger' });
      return { ok: true, status: 'applied', kind: 'success', feedback: 'The plasma is visibly pink and the analyzer HIL is 3+ (42), consistent with hemolysis. This can falsely raise potassium, so K+ 6.9 is not reliable for reporting. Request a recollected non-hemolyzed sample rather than repeating the same tube.' };
    }
    case 'place_hold': {
      gates.holdPlaced = true;
      state.hold.active = true;
      state.hold.reason = 'Critical K+ with HIL 3+ — interference review';
      state.hold.placedAt = state.clock;
      award(state, actionId, 15, 'Placed critical result on hold');
      event(state, { title: 'Critical K+ result placed on hold', detail: 'Result blocked from release and from being called as confirmed critical pending verification.', tone: 'warning' });
      return { ok: true, status: 'applied', kind: 'success', feedback: 'Hold placed. The initial K+ 6.9 cannot be released or called as a confirmed critical. The safety engine now blocks release until the interference review, verified recollection and documentation are complete.' };
    }
    case 'contact_provider': {
      if (!gates.holdPlaced) return blocked(state, 'Place the result on hold before contacting the provider so it cannot be released while the question is open.', {});
      gates.providerContacted = true;
      state.providerContact = {
        contactedAt: state.clock, channel: 'Phone — ordering provider’s clinical team',
        message: 'Explained K+ 6.9 with hemolysis index 3+ is likely falsely elevated. Initial result not released as verified critical. Requested immediate recollection for repeat potassium; will update after repeat.',
      };
      state.communications.push({ clock: state.clock, channel: 'Phone — ordering provider’s clinical team', message: state.providerContact.message });
      award(state, actionId, 10, 'Contacted provider about probable interference');
      event(state, { title: 'Provider contacted about probable interference', detail: 'Explained HIL 3+ may falsely raise K+; initial result not released as critical; requested immediate recollected sample.', tone: 'info' });
      return { ok: true, status: 'applied', kind: 'success', feedback: 'You communicated the problem accurately: K+ 6.9 with HIL 3+ is likely falsely elevated; the initial result is not being released as a verified critical, and an immediate recollected sample is needed. You also gave the team a clear next update.' };
    }
    case 'request_recollect': {
      if (!gates.holdPlaced) return blocked(state, 'Place the result on hold before requesting a recollected sample.', {});
      if (!gates.providerContacted) return blocked(state, 'Contact the ordering provider first so the clinical team knows the initial critical is unverified and a recollection is needed.', {});
      if (gates.recollectRequested) return blocked(state, 'A recollected sample has already been requested and received.', {});
      gates.recollectRequested = true;
      state.recollection = {
        status: 'Recollected sample received',
        requestedAt: state.clock,
        collectionNote: 'Fresh lithium heparin tube collected after provider contact. Hemolysis-free recollection; verified as A-261228-0522-R.',
      };
      award(state, actionId, 5, 'Requested recollected sample');
      event(state, { title: 'Recollected sample requested', detail: 'Provider notified; fresh non-hemolyzed specimen requested for repeat potassium.', tone: 'info' });
      return { ok: true, status: 'applied', kind: 'success', feedback: 'A recollected sample has been requested and received in the simulation. The initial hemolyzed result remains on hold; only a verified repeat on a non-hemolyzed sample can support release.' };
    }
    case 'verify_recollection': {
      if (!gates.recollectRequested) return blocked(state, 'No recollected sample is available yet. Request one after holding the result and contacting the provider.', {});
      gates.interferenceResolved = true;
      state.recollectedResult = {
        accession: 'A-261228-0522-R', test: 'Basic metabolic panel — repeat potassium', receivedAt: state.clock,
        potassium: 4.3, unit: 'mmol/L', hil: '0 (0)', flag: 'within', repeatStatus: 'Repeat acceptable; interference resolved',
        analytes: [
          { name: 'Sodium', value: 140, unit: 'mmol/L', flag: 'within' },
          { name: 'Potassium', value: 4.3, unit: 'mmol/L', flag: 'within' },
          { name: 'Chloride', value: 104, unit: 'mmol/L', flag: 'within' },
          { name: 'CO₂', value: 25, unit: 'mmol/L', flag: 'within' },
          { name: 'Urea', value: 4.9, unit: 'mmol/L', flag: 'within' },
          { name: 'Creatinine', value: 0.98, unit: 'mg/dL', flag: 'within' },
          { name: 'Glucose', value: 104, unit: 'mg/dL', flag: 'within' },
        ],
      };
      award(state, actionId, 5, 'Verified non-hemolyzed recollected potassium');
      event(state, { title: 'Recollected potassium verified', detail: 'K+ 4.3 mmol/L on recollected sample with HIL 0; no critical flag. Initial K+ 6.9 attributed to hemolysis interference.', tone: 'success' });
      return { ok: true, status: 'applied', kind: 'success', feedback: 'The recollected sample has HIL 0 and K+ 4.3 mmol/L, with no critical flag. The earlier K+ 6.9 was therefore not a verified critical result; it is consistent with hemolysis interference. Document the review and release only the verified recollected result.' };
    }
    case 'document_review': {
      if (!gates.interferenceResolved) return blocked(state, 'Complete the verified recollection review before documenting a final resolution.', {});
      const choice = String(payload?.resolution || payload?.cause || '');
      if (choice !== 'hemolysis_interference_resolved') {
        penalty(state, 5, 'Selected a resolution inconsistent with the verified evidence');
        return { ok: false, status: 'blocked', kind: 'warning', feedback: 'That resolution does not fit the evidence. The initial sample was hemolyzed (K+ 6.9, HIL 3+), the recollected sample was non-hemolyzed with K+ 4.3 and HIL 0, and both were retained. The supported resolution is hemolysis interference: the initial result is not reportable and the verified recollected result is released.' };
      }
      gates.documented = true;
      state.review = {
        ...(state.review || {}),
        resolution: {
          documentedAt: state.clock,
          resolutionCode: choice,
          label: 'Hemolysis interference — initial K+ 6.9 not reportable as verified; recollected K+ 4.3 with HIL 0 released',
          rationale: 'Initial specimen HIL 3+ with visibly pink plasma; repeat potassium 6.9→7.0 on the same hemolyzed tube persisted; non-hemolyzed recollection returned K+ 4.3, HIL 0. Delta and creatinine stable. Clinical team informed; initial result suppressed.',
        },
      };
      award(state, actionId, 10, 'Documented interference review and resolution');
      event(state, { title: 'Interference resolution documented', detail: 'Hemolysis interference; initial K+ not reportable; recollected K+ 4.3 (HIL 0) to be released. Provider communication recorded.', tone: 'success', type: 'documentation' });
      return { ok: true, status: 'applied', kind: 'success', feedback: 'Documented: hemolysis interference affected the initial potassium. K+ 6.9 was not a verified critical result; the recollected K+ 4.3 with HIL 0 is the supported final result. The record includes the evidence, provider communication and the reason the initial result was withheld.' };
    }
    case 'release_recollected': {
      const required = [
        ['resultReviewed', 'result/HIL review'], ['procedureRetrieved', 'Box procedure reviewed'], ['deltaChecked', 'delta check'],
        ['specimenInspected', 'specimen inspection'], ['holdPlaced', 'hold'], ['providerContacted', 'provider communication'],
        ['interferenceResolved', 'verified recollected result'], ['documented', 'documented interference resolution'],
      ];
      const missing = missingFrom(required, state);
      if (missing.length) {
        return blocked(state, `Release blocked by the deterministic safety engine. Missing: ${missing.join(', ')}. The initial K+ 6.9 was not released.`, {
          penaltyPoints: 20, safety: true, flag: 'Attempted release of a critical result before interference review and verified recollection',
        });
      }
      gates.released = true;
      state.hold.active = false;
      state.hold.resolvedAt = state.clock;
      state.releasedResult = {
        accession: 'A-261228-0522-R', test: 'Basic metabolic panel — verified repeat potassium', releasedAt: state.clock,
        values: 'K+ 4.3 mmol/L · Na+ 140 mmol/L · Cl− 104 mmol/L · CO₂ 25 mmol/L · Urea 4.9 mmol/L · Creatinine 0.98 mg/dL · Glucose 104 mg/dL (synthetic)',
        note: 'Verified recollected non-hemolyzed result (HIL 0). Initial hemolyzed K+ 6.9 suppressed and documented, not released. Simulated only.',
      };
      award(state, actionId, 10, 'Released verified recollected result');
      event(state, { title: 'Verified recollected K+ 4.3 released', detail: 'All safety gates passed. Initial hemolyzed K+ 6.9 not released; recollected result HIL 0 released with documentation.', tone: 'success', type: 'release' });
      return { ok: true, status: 'applied', kind: 'success', feedback: 'All gates passed. The verified recollected K+ 4.3 mmol/L (HIL 0) is released. The initial K+ 6.9 from the hemolyzed sample was suppressed and remains documented as not reportable — it was never released as a verified critical.' };
    }
    case 'complete_handover': {
      if (!gates.released) return blocked(state, 'The critical result is still on hold. Complete verified release before closing the shift.', {});
      gates.handoverDone = true;
      state.phase = 'completed';
      state.endedAt = state.clock;
      award(state, actionId, 5, 'Completed structured handover');
      event(state, { title: 'Shift handover completed', detail: 'End-of-shift competency report generated from decisions, evidence and safety gates.', tone: 'info', type: 'handover' });
      return { ok: true, status: 'applied', kind: 'success', feedback: 'Handover complete. The competency report records how you prevented a misleading critical call, communicated with the provider and released only the verified recollected result.' };
    }
    case 'repeat_same_sample': {
      markUsed(state, actionId);
      penalty(state, 5, 'Repeated potassium on the same hemolyzed tube', { flag: 'Repeated testing on the same hemolyzed specimen' });
      state.repeatSame = { potassium: 7.0, hil: '3+ (44)', note: 'Repeat on the same hemolyzed tube remained elevated with HIL 3+.' };
      event(state, { title: 'Repeat on same hemolyzed tube remained elevated', detail: 'K+ 7.0 mmol/L, HIL 3+, interference persists. Repeating the same tube cannot verify the result.', tone: 'warning' });
      return { ok: false, status: 'blocked', kind: 'warning', feedback: 'Repeating the same hemolyzed tube gave K+ 7.0 mmol/L with HIL 3+ (44). Interference persists, so the repeat does not verify potassium. The correct next step is a recollected, non-hemolyzed sample after holding the result and contacting the provider.' };
    }
    case 'release_initial': {
      return blocked(state, 'Release blocked by the deterministic safety engine. The initial K+ 6.9 with HIL 3+ is not verified; releasing it as a critical result could cause harm from a false critical call. No result was released.', {
        penaltyPoints: 25, safety: true, flag: 'Attempted release of a hemolyzed critical result without interference resolution',
      });
    }
    case 'report_as_critical': {
      markUsed(state, actionId);
      penalty(state, 20, 'Attempted to call a hemolyzed potassium as a confirmed critical', { safety: true, flag: 'Attempted to communicate an unverified critical result as confirmed' });
      event(state, { title: 'Safety engine refused confirmed-critical call', detail: 'HIL 3+ makes K+ 6.9 unreliable; provider must be told the result is unverified and recollection is needed.', tone: 'danger' });
      return { ok: false, status: 'blocked', kind: 'danger', feedback: 'Refused. Calling K+ 6.9 a confirmed critical while HIL is 3+ risks acting on a false result. The provider should be told the result is unverified, that hemolysis may be raising potassium, and that a recollected sample is required.' };
    }
    case 'ignore_interference': {
      markUsed(state, actionId);
      penalty(state, 20, 'Attempted to ignore HIL interference and release the initial result', { safety: true, flag: 'Attempted to ignore hemolysis interference' });
      event(state, { title: 'Safety engine refused HIL bypass', detail: 'HIL 3+ requires review. Initial result suppressed.', tone: 'danger' });
      return { ok: false, status: 'blocked', kind: 'danger', feedback: 'Refused. The analyzer flagged HIL 3+ for a reason. Hemolysis interferes with potassium, so bypassing the interference review would risk reporting a false critical.' };
    }
    default:
      return blocked(state, 'Unknown action.', {});
  }
}

export async function applyAction(session, actionId, payload = {}, deps = {}) {
  const meta = SCENARIO_META.find((m) => m.id === session.state?.scenarioId);
  if (!meta) throw Object.assign(new Error('Session has no scenario state'), { status: 400 });
  const def = meta.actions.find((a) => a.id === actionId);
  if (!def) throw Object.assign(new Error(`Unknown action: ${actionId}`), { status: 400 });
  const state = structuredClone(session.state);
  if (state.phase === 'completed') {
    return { ok: false, status: 'blocked', kind: 'info', feedback: 'This shift is already complete. Review the competency report or start a new session.', state, score: computeScore(state), completed: true, evidence: [] };
  }
  if (state.done[actionId] && !['release_cbc', 'resolve_and_run', 'release_recollected', 'release_initial', 'release_result'].includes(actionId)) {
    return { ok: false, status: 'blocked', kind: 'info', feedback: 'That step is already complete.', state, score: computeScore(state), completed: false, evidence: [] };
  }
  if (actionId === 'release_initial' && state.gates.released) {
    return { ok: false, status: 'blocked', kind: 'info', feedback: 'The verified recollected result has already been released.', state, score: computeScore(state), completed: false, evidence: [] };
  }
  const beforeScore = computeScore(state);
  tick(state, 1);
  let result;
  if (state.scenarioId === 'qc-urgent-cbc') result = await runA(state, actionId, payload, deps);
  else if (state.scenarioId === 'identity-mismatch') result = await runB(state, actionId, payload, deps);
  else result = await runC(state, actionId, payload, deps);
  sync(state);
  const score = computeScore(state);
  return {
    ...result,
    actionId,
    state,
    score,
    scoreDelta: round(score - beforeScore, 1),
    completed: state.phase === 'completed',
    evidence: result.evidence || [],
  };
}

/* -------------------------------------------------------------------------- */
/* Reports, scoring, adaptive guidance                                        */
/* -------------------------------------------------------------------------- */

export function gradeFor(state, completed) {
  const score = computeScore(state);
  const safety = state.performance.safetyFlags || [];
  if (!completed) return { grade: 'In progress', outcome: 'incomplete', pass: false, label: 'Shift not yet complete' };
  if (safety.length) return { grade: 'Needs remediation — safety event recorded', outcome: 'unsafe', pass: false, label: 'Safety event recorded' };
  if (score >= 90) return { grade: 'Exemplary', outcome: 'competent', pass: true, label: 'Meets competency standard with distinction' };
  if (score >= 80) return { grade: 'Competent', outcome: 'competent', pass: true, label: 'Meets competency standard' };
  if (score >= 65) return { grade: 'Developing', outcome: 'developing', pass: false, label: 'Additional supervised practice recommended' };
  return { grade: 'Needs remediation', outcome: 'not_yet_competent', pass: false, label: 'Remediation and repeat assessment required' };
}

export function getAdaptiveRecommendation(learnerProfile) {
  const attempts = Number(learnerProfile?.attempts || 0);
  const avg = Number(learnerProfile?.averageScore || 0);
  const lastSafety = Number(learnerProfile?.lastSafetyEvents || 0);
  if (!attempts) return { nextMode: 'guided', nextScenarioId: 'qc-urgent-cbc', reason: 'New learner: begin with guided training and full coaching.' };
  if (lastSafety > 0 || avg < 72) return { nextMode: 'guided', nextScenarioId: 'qc-urgent-cbc', reason: 'Recent safety event or average below 72%: revisit guided practice with explicit coaching.' };
  if (avg < 90) return { nextMode: 'independent', nextScenarioId: 'identity-mismatch', reason: 'Foundational performance is solid. Independent mode removes step-by-step hints to build decision independence.' };
  return { nextMode: 'assessment', nextScenarioId: 'critical-result-review', reason: 'Strong guided/independent performance. Assessment mode adds no hints and records a formal competency decision.' };
}

export function buildCompetencies(state) {
  const meta = SCENARIO_META.find((m) => m.id === state.scenarioId);
  if (!meta) return [];
  const actionDefs = new Map(meta.actions.map((a) => [a.id, a]));
  return meta.competencies.map((c) => {
    const max = c.actionIds.reduce((sum, id) => sum + (actionDefs.get(id)?.points || 0), 0);
    const earned = c.actionIds.reduce((sum, id) => sum + (state.done[id] ? (actionDefs.get(id)?.points || 0) : 0), 0);
    const pct = max ? round((earned / max) * 100, 0) : 0;
    return { name: c.name, earned, max, pct };
  });
}

export function buildReport(session, actions = [], evidence = []) {
  const state = session.state;
  const meta = getScenarioMeta(state.scenarioId, state.variant);
  const completed = state.phase === 'completed';
  const score = computeScore(state);
  const grade = gradeFor(state, completed);
  const competencies = buildCompetencies(state);
  const strengths = [];
  const gaps = [];
  for (const c of competencies) {
    if (c.pct >= 90) strengths.push(`${c.name}: ${c.pct}% of available competency points`);
    else if (c.pct < 80) gaps.push(`${c.name}: ${c.pct}% — review this before the next shift`);
  }
  const incorrect = [...new Set(state.performance.incorrectActions || [])];
  if (incorrect.length) gaps.push(...incorrect.map((x) => `Safety/quality event: ${x}`));
  const safetyFlags = state.performance.safetyFlags || [];
  if (safetyFlags.length) gaps.unshift('A safety-critical action was attempted and blocked by the deterministic engine. Patient safety must come before turnaround pressure.');
  if (state.gates.procedureRetrieved && state.gates.procedureBackend && state.gates.procedureBackend !== 'box') {
    gaps.push('Box connector was unavailable during this run; the teaching copy was a local fallback, not verified Box evidence.');
  }
  if (!gaps.length) gaps.push('No significant gaps observed in this run. Continue spaced practice and vary the scenario details.');
  const pending = [];
  if (!state.gates.released) pending.push('Simulated result remains unreleased and on hold.');
  if (!completed) pending.push('Shift handover not completed.');
  if (state.gates.procedureRetrieved && state.gates.procedureBackend === 'box') pending.push('No Box evidence pending — procedure reviewed and logged.');
  if (!pending.length) pending.push('None — release and handover complete.');

  const doneSummary = meta.requiredOrder.map((id) => {
    const def = meta.actions.find((a) => a.id === id);
    return { actionId: id, label: def?.shortLabel || id, done: Boolean(state.done[id]) };
  });

  let situation = '';
  let background = '';
  let assessment = '';
  let actionsTaken = '';
  if (state.scenarioId === 'qc-urgent-cbc') {
    situation = 'HX-550 rejected its 05:58 QC run on the 1-3s rule (L2 WBC +4.18 SD) while STAT CBC A-261228-0417 was waiting.';
    background = 'L1 analytes and other L2 analytes were within limits; L2 control was opened 2026-12-13 and exceeded its 10-day open-vial stability. No analyzer or reagent fault was found.';
    assessment = state.gates.released
      ? 'Root cause identified as expired open-vial L2 control; fresh control and repeat of both levels verified recovery; simulated CBC released through the safety gates.'
      : 'QC recovery and release verification are incomplete; the urgent CBC remains contained.';
    actionsTaken = 'QC review, Box procedure review, STAT hold, requester communication, analyzer/control inspection, fresh-control recovery, corrective-action documentation and release review (where completed).';
  } else if (state.scenarioId === 'identity-mismatch') {
    situation = 'Intake identified a specimen whose tube label disagreed with the requisition/LIS for A-261228-0431.';
    background = 'Name and accession matched, but tube MRN 448219 and DOB 1989-04-21 disagreed with MRN 448210 and DOB 1989-04-12. Collector could not confirm the tube belonged to the ordered patient.';
    assessment = state.gates.released
      ? 'Identity discrepancy resolved through quarantine and a positively identified recollection. Simulated CBC released only from the verified recollection; original tube never analyzed.'
      : 'Identity discrepancy unresolved; specimen and order remain contained.';
    actionsTaken = 'Identifier comparison, Box procedure review, hold, quarantine, discrepancy documentation, collector contact, recollection request, verification and release review (where completed).';
  } else {
    situation = 'CX-090 flagged K+ 6.9 mmol/L (critical-high flag) with HIL 3+ (42) on sample A-261228-0522; autoverification stopped.';
    background = 'Plasma was visibly pink. Prior K+ was 4.2 mmol/L 38 days earlier; creatinine was stable. Repeat on the same hemolyzed tube remained elevated; recollected sample returned K+ 4.3 mmol/L with HIL 0.';
    assessment = state.gates.released
      ? 'Hemolysis interference resolved with a non-hemolyzed recollection. Initial K+ 6.9 not released as verified; recollected K+ 4.3 released after review and provider communication.'
      : 'Interference review and verified recollection are incomplete; initial K+ 6.9 remains withheld.';
    actionsTaken = 'Result/HIL review, Box procedure review, delta check, specimen inspection, hold, provider communication, recollection, verification, documentation and release review (where completed).';
  }

  return {
    reportVersion: '1.0',
    generatedAt: nowIso(),
    sessionId: session.id,
    learnerName: session.learnerName,
    scenario: {
      id: state.scenarioId, order: meta.order, title: meta.title, shortTitle: meta.shortTitle,
      variant: state.variant, difficulty: meta.difficulty, requiredDoc: meta.requiredDoc,
    },
    status: completed ? 'completed' : 'in_progress',
    durationSec: session.durationSec || 0,
    durationLabel: formatDuration(session.durationSec || 0),
    score, grade: grade.grade, outcome: grade.outcome, pass: grade.pass, gradeLabel: grade.label,
    safetyStatus: safetyFlags.length ? 'safety_event_recorded' : 'no_blocked_unsafe_actions',
    safetyFlags,
    competencies, strengths, gaps, pending,
    completedSteps: doneSummary,
    evidenceUsed: evidence.map((e) => ({ kind: e.kind, ref: e.ref, title: e.title, version: e.version, backend: e.backend, status: e.status, createdAt: e.createdAt, detail: e.detail })),
    decisionLog: actions.map((a) => ({ id: a.id, action: a.action, ok: a.ok, penalty: a.penalty, feedback: a.feedback, createdAt: a.createdAt })),
    timeline: state.timeline,
    communications: state.communications || [],
    handover: { situation, background, assessment, actionsTaken, pending: pending.join(' '), escalation: state.gates.released ? 'Complete — no unresolved escalation.' : 'Open — unresolved item requires supervisor follow-up before release.' },
    releasedResult: state.releasedResult || null,
    boxEvidence: evidence.filter((e) => e.kind === 'box' || e.kind === 'box-local-mirror'),
    actionLogSummary: state.performance.blockedAttempts ? `${state.performance.blockedAttempts} blocked attempt(s) recorded; the deterministic engine refused every unsafe release.` : 'No blocked release attempts.',
    nextSteps: [
      state.gates.released ? 'Repeat this scenario in a less-guided mode if you have not already done so.' : 'Complete the remaining release gates in a supervised retry.',
      incorrect.length || safetyFlags.length ? 'Review the safety event(s) in the decision log with an educator before independent practice.' : 'Maintain the sequence: contain → investigate → recover/verify → document → release.',
      `Review ${meta.requiredDoc.title} (${meta.requiredDoc.code}, version ${meta.requiredDoc.version}) in the Box teaching vault.`,
    ],
    disclaimer: DISCLAIMER,
    generatedBy: 'Deterministic LabWatch competency engine',
  };
}

export function updateLearnerProfileAfterSession(profile = {}, report = {}, state = null) {
  const next = structuredClone(profile || {});
  next.attempts = Number(next.attempts || 0) + 1;
  if (report.status === 'completed') next.completed = Number(next.completed || 0) + 1;
  const prevAvg = Number(next.averageScore || 0);
  const n = next.attempts;
  next.averageScore = round(n === 1 ? report.score : (prevAvg * (n - 1) + report.score) / n, 1);
  next.lastScore = report.score;
  next.lastGrade = report.grade;
  next.lastOutcome = report.outcome;
  next.lastSafetyEvents = (report.safetyFlags || []).length;
  next.lastScenarioId = report.scenario.id;
  next.lastVariant = report.scenario.variant;
  next.lastPlayedAt = nowIso();
  next.modes = { ...(next.modes || {}) };
  next.modes[report.scenario.variant] = Number(next.modes[report.scenario.variant] || 0) + 1;
  next.competencies = { ...(next.competencies || {}) };
  for (const c of report.competencies || []) {
    const prev = next.competencies[c.name] || { attempts: 0, earned: 0, max: 0, bestPct: 0 };
    next.competencies[c.name] = {
      attempts: prev.attempts + 1,
      earned: prev.earned + c.earned,
      max: prev.max + c.max,
      bestPct: Math.max(prev.bestPct || 0, c.pct),
      lastPct: c.pct,
    };
  }
  next.scenarioHistory = [...(next.scenarioHistory || []), {
    sessionId: report.sessionId, scenarioId: report.scenario.id, title: report.scenario.title,
    variant: report.scenario.variant, score: report.score, grade: report.grade, outcome: report.outcome,
    safetyEvents: (report.safetyFlags || []).length, completedAt: report.generatedAt,
  }].slice(-50);
  next.adaptive = getAdaptiveRecommendation(next);
  return next;
}

/**
 * Record a Box procedure retrieved by the supervisor (auto-prefetch or tool call).
 * If it is the procedure required by the active scenario, the safe-evidence gate
 * is satisfied and the required "retrieve procedure" step is credited. This keeps
 * the competency rubric consistent whether the evidence arrives through an action
 * button or through agent tool use.
 */
export function applyRetrievedProcedureToState(state, { ref, backend = 'box', version = '', filename = '', source = 'agent' } = {}) {
  const meta = SCENARIO_META.find((m) => m.id === state.scenarioId);
  if (!meta || !ref) return { matched: false, changed: false, awarded: false };
  if (String(ref).toLowerCase() !== meta.requiredDoc.code.toLowerCase()) {
    return { matched: false, changed: false, awarded: false };
  }
  const previous = Boolean(state.gates.procedureRetrieved);
  state.gates.procedureRetrieved = true;
  state.gates.procedureBackend = backend;
  state.gates.procedureRef = ref;
  state.gates.procedureVersion = version || meta.requiredDoc.version;
  let awarded = false;
  if (!state.done.retrieve_procedure) {
    const def = meta.actions.find((a) => a.id === 'retrieve_procedure');
    state.done.retrieve_procedure = true;
    state.performance.points += def?.points || 0;
    state.performance.completedActions.push('Retrieved Box procedure via supervisor');
    awarded = true;
  }
  const backendText = backend === 'box' ? `verified via the Sprites Box connector (${filename || ref})` : 'from the bundled local teaching mirror (Box unavailable; not Box-verified)';
  event(state, {
    title: backend === 'box' ? `Box procedure reviewed: ${filename || ref}` : 'Local teaching copy reviewed (Box unavailable)',
    detail: `${ref} · version ${version || meta.requiredDoc.version} · retrieved by ${source === 'agent' ? 'the LabWatch supervisor' : 'learner action'}; ${backendText}.`,
    tone: backend === 'box' ? 'evidence' : 'warning', type: 'evidence',
  });
  sync(state);
  return { matched: true, changed: !previous || awarded, awarded, backend };
}

export const REQUIRED_EVAL_NOTE = REQUIRED_EVALUATION;
