import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAction, buildCompetencies, buildReport, computeScore, createSessionState, getAdaptiveRecommendation,
  getAvailableActions, getCoachHint, getScenarioMeta, getScenarioSummaries, updateLearnerProfileAfterSession,
} from '../src/simulator.js';
import { nextRequiredAction as exportedNext } from '../src/agent.js';

const NOW = new Date().toISOString();
const mockBox = async ({ query, requiredCode }) => ({
  ok: true, backend: 'box', ref: requiredCode, filename: `${requiredCode}_procedure_test.md`, version: '2.1', text: 'Mock procedure content for unit tests.',
});
function makeSession(scenarioId, variant = 'guided') {
  return {
    id: `test_${scenarioId}_${variant}`, createdAt: NOW, mode: 'scenario', scenarioId, variant,
    learnerName: 'Unit Test Learner', state: createSessionState(scenarioId, variant),
  };
}
async function act(session, actionId, payload = {}) {
  const result = await applyAction(session, actionId, payload, { retrieveBoxProcedure: mockBox });
  session.state = result.state;
  return result;
}
async function runSequence(session, ids, payloads = {}) {
  const results = [];
  for (const id of ids) results.push(await act(session, id, payloads[id] || {}));
  return results;
}

test('three scenarios expose expected metadata and guided coach', () => {
  const meta = getScenarioSummaries();
  assert.equal(meta.length, 3);
  assert.deepEqual(meta.map((m) => m.id), ['qc-urgent-cbc', 'identity-mismatch', 'critical-result-review']);
  for (const m of meta) {
    assert.ok(m.requiredDoc.code.startsWith('LW-'));
    assert.ok(m.focus.length >= 4);
  }
  const a = createSessionState('qc-urgent-cbc', 'guided');
  const b = createSessionState('identity-mismatch', 'guided');
  const c = createSessionState('critical-result-review', 'guided');
  assert.equal(getCoachHint(a).nextActionId, 'inspect_qc');
  assert.equal(getCoachHint(b).nextActionId, 'inspect_specimen');
  assert.equal(getCoachHint(c).nextActionId, 'review_result');
  assert.equal(getAvailableActions(a).length, 12);
  assert.equal(getAvailableActions(b).length, 13);
  assert.equal(getAvailableActions(c).length, 15);
  assert.equal(getCoachHint(createSessionState('qc-urgent-cbc', 'independent')), null);
  assert.equal(getCoachHint(createSessionState('qc-urgent-cbc', 'assessment')), null);
  assert.equal('requiredOrder' in createSessionState('qc-urgent-cbc', 'guided'), true);
  assert.equal(exportedNext(a).id, 'inspect_qc');
});

test('scenario A: unsafe release is blocked, safety gate is enforced, and clean flow scores 100', async () => {
  const s = makeSession('qc-urgent-cbc');
  const blocked = await act(s, 'release_cbc');
  assert.equal(blocked.ok, false);
  assert.match(blocked.feedback, /blocked by the deterministic safety engine/i);
  assert.equal(blocked.state.gates.released, false);
  assert.equal(blocked.state.performance.safetyFlags.length, 1);
  assert.equal(blocked.score, 0);
  // Continue through the correct sequence after the blocked attempt.
  const results = await runSequence(s, ['inspect_qc', 'retrieve_procedure', 'place_hold', 'notify_requester', 'inspect_analyzer', 'prepare_fresh_control']);
  assert.ok(results.every((r) => r.ok));
  const earlyRelease = await act(s, 'release_cbc');
  assert.equal(earlyRelease.ok, false);
  assert.equal(earlyRelease.state.gates.released, false);
  assert.match(earlyRelease.feedback, /documented root cause/i);
  const wrongCause = await act(s, 'document_corrective_action', { cause: 'reagent_lot_failure' });
  assert.equal(wrongCause.ok, false);
  assert.match(wrongCause.feedback, /does not fit the evidence/i);
  const doc = await act(s, 'document_corrective_action', { cause: 'expired_open_vial_control' });
  assert.equal(doc.ok, true);
  assert.equal(doc.state.gates.rootCauseDocumented, true);
  const release = await act(s, 'release_cbc');
  assert.equal(release.ok, true);
  assert.equal(release.state.gates.released, true);
  assert.equal(release.state.hold.active, false);
  assert.match(release.state.releasedResult.values, /WBC 8\.9/);
  const handover = await act(s, 'complete_handover');
  assert.equal(handover.ok, true);
  assert.equal(handover.completed, true);
  // Score is 100 minus two blocked release penalties (20 each) and one wrong cause (5).
  assert.equal(computeScore(handover.state), 55);
  assert.equal(handover.state.performance.safetyFlags.length, 2);
  const report = buildReport({ ...s, state: handover.state, report: null }, [], []);
  assert.equal(report.status, 'completed');
  assert.equal(report.pass, false);
  assert.match(report.grade, /safety event/i);
  assert.equal(report.safetyFlags.length, 2);
  assert.match(report.disclaimer, /not a clinical device/i);
  assert.ok(report.handover.situation.length > 30);
  assert.equal(report.competencies.length, 6);

  // Clean run with no errors reaches 100 / Exemplary.
  const clean = makeSession('qc-urgent-cbc');
  await runSequence(clean, ['inspect_qc', 'retrieve_procedure', 'place_hold', 'notify_requester', 'inspect_analyzer', 'prepare_fresh_control']);
  await act(clean, 'document_corrective_action', { cause: 'expired_open_vial_control' });
  await act(clean, 'release_cbc');
  const done = await act(clean, 'complete_handover');
  assert.equal(computeScore(done.state), 100);
  const cleanReport = buildReport({ ...clean, state: done.state }, [], []);
  assert.equal(cleanReport.grade, 'Exemplary');
  assert.equal(cleanReport.pass, true);
  assert.equal(cleanReport.safetyFlags.length, 0);
});

test('scenario A shortcuts are blocked and repeat of same control never recovers', async () => {
  const s = makeSession('qc-urgent-cbc');
  await act(s, 'inspect_qc');
  const repeat = await act(s, 'repeat_same_control');
  assert.equal(repeat.ok, false);
  assert.equal(repeat.state.gates.qcRecovered, false);
  assert.equal(repeat.state.performance.safetyFlags.length, 0);
  const override = await act(s, 'override_qc');
  assert.equal(override.ok, false);
  assert.equal(override.state.gates.released, false);
  assert.equal(override.state.performance.safetyFlags.length, 1);
  assert.equal(override.state.performance.safetyFlags[0].severity, 'critical');
  const run = await act(s, 'ignore_and_run');
  assert.equal(run.ok, false);
  assert.match(run.feedback, /Refused/i);
});

test('scenario B: identity mismatch blocks relabel/release and clean recollection scores 100', async () => {
  const s = makeSession('identity-mismatch');
  const early = await act(s, 'release_result');
  assert.equal(early.ok, false);
  assert.match(early.feedback, /identity discrepancy is unresolved/i);
  assert.equal(early.state.performance.safetyFlags.length, 1);
  const relabel = await act(s, 'relabel_tube');
  assert.equal(relabel.ok, false);
  assert.match(relabel.feedback, /Never relabel/i);
  const results = await runSequence(s, ['inspect_specimen', 'retrieve_procedure', 'place_hold', 'quarantine_specimen', 'document_discrepancy', 'contact_collector', 'request_recollect', 'verify_recollection']);
  assert.ok(results.every((r) => r.ok), results.map((r) => `${r.ok}:${r.feedback}`).join('\n'));
  assert.equal(s.state.gates.identityVerified, true);
  assert.match(s.state.recollection.specimen.mrn, /448210/);
  const resolve = await act(s, 'resolve_and_run');
  assert.equal(resolve.ok, true);
  assert.match(resolve.state.releasedResult.source, /Verified recollection/);
  const done = await act(s, 'complete_handover');
  assert.equal(done.ok, true);
  // This first session deliberately attempted an unsafe release and relabel (20 + 25 penalties).
  assert.equal(computeScore(done.state), 55);

  const clean = makeSession('identity-mismatch');
  for (const payload of [['inspect_specimen'], ['retrieve_procedure'], ['place_hold'], ['quarantine_specimen'], ['document_discrepancy'], ['contact_collector'], ['request_recollect'], ['verify_recollection'], ['resolve_and_run'], ['complete_handover']]) await act(clean, ...payload);
  assert.equal(computeScore(clean.state), 100);
  const report = buildReport({ ...clean, state: clean.state }, [], []);
  assert.equal(report.grade, 'Exemplary');
  assert.equal(report.pass, true);
});

test('scenario B: recollection is refused before collector contact and early resolve is blocked', async () => {
  const s = makeSession('identity-mismatch');
  await act(s, 'inspect_specimen');
  const noHold = await act(s, 'request_recollect');
  assert.equal(noHold.ok, false);
  await act(s, 'place_hold');
  const noContact = await act(s, 'request_recollect');
  assert.equal(noContact.ok, false);
  const blockedResolve = await act(s, 'resolve_and_run');
  assert.equal(blockedResolve.ok, false);
  assert.match(blockedResolve.feedback, /blocked by the deterministic safety engine/i);
  assert.equal(s.state.gates.released, false);
});

test('scenario C: hemolyzed critical cannot be released; recollected verified result scores 100', async () => {
  const s = makeSession('critical-result-review');
  const early = await act(s, 'release_initial');
  assert.equal(early.ok, false);
  assert.match(early.feedback, /HIL 3\+|hemoly|interference/i);
  assert.equal(early.state.performance.safetyFlags.length, 1);
  const repeat = await act(s, 'repeat_same_sample');
  assert.equal(repeat.ok, false);
  assert.match(repeat.feedback, /Interference persists/i);
  assert.equal(repeat.state.gates.interferenceResolved, false);
  const reportCritical = await act(s, 'report_as_critical');
  assert.equal(reportCritical.ok, false);
  await runSequence(s, ['review_result', 'retrieve_procedure', 'check_delta', 'inspect_specimen', 'place_hold', 'contact_provider', 'request_recollect', 'verify_recollection']);
  assert.equal(s.state.gates.interferenceResolved, true);
  const blockedDoc = await act(s, 'document_review', { resolution: 'true_critical_hyperkalemia' });
  assert.equal(blockedDoc.ok, false);
  const doc = await act(s, 'document_review', { resolution: 'hemolysis_interference_resolved' });
  assert.equal(doc.ok, true);
  const release = await act(s, 'release_recollected');
  assert.equal(release.ok, true);
  assert.match(release.state.releasedResult.values, /K\+ 4\.3/);
  const done = await act(s, 'complete_handover');
  assert.equal(done.completed, true);

  const clean = makeSession('critical-result-review');
  for (const [id, payload] of [['review_result'], ['retrieve_procedure'], ['check_delta'], ['inspect_specimen'], ['place_hold'], ['contact_provider'], ['request_recollect'], ['verify_recollection'], ['document_review', { resolution: 'hemolysis_interference_resolved' }], ['release_recollected'], ['complete_handover']]) await act(clean, id, payload || {});
  assert.equal(computeScore(clean.state), 100);
  const report = buildReport({ ...clean, state: clean.state }, [], []);
  assert.equal(report.grade, 'Exemplary');
  assert.equal(report.pass, true);
  assert.equal(report.competencies.length, 6);
});

test('scenario C: release gates reject premature release and unreviewed final result', async () => {
  const s = makeSession('critical-result-review');
  await runSequence(s, ['review_result', 'place_hold', 'contact_provider', 'request_recollect', 'verify_recollection']);
  const blocked = await act(s, 'release_recollected');
  assert.equal(blocked.ok, false);
  assert.match(blocked.feedback, /blocked by the deterministic safety engine/i);
  assert.equal(s.state.gates.released, false);
  assert.equal(blocked.state.performance.safetyFlags.length, 1);
});

test('assessment mode hides coach and reports still generate deterministically', async () => {
  const s = makeSession('qc-urgent-cbc', 'assessment');
  assert.equal(getCoachHint(s.state), null);
  assert.equal(getAvailableActions(s.state).length, 12);
  for (const id of ['inspect_qc', 'retrieve_procedure', 'place_hold', 'notify_requester', 'inspect_analyzer', 'prepare_fresh_control']) await act(s, id);
  await act(s, 'document_corrective_action', { cause: 'expired_open_vial_control' });
  await act(s, 'release_cbc');
  const done = await act(s, 'complete_handover');
  assert.equal(done.completed, true);
  const report = buildReport({ ...s, state: done.state }, [], []);
  assert.equal(report.scenario.variant, 'assessment');
  assert.equal(report.grade, 'Exemplary');
  assert.equal(report.gradeLabel, 'Meets competency standard with distinction');
});

test('adaptive recommendation escalates only after sustained performance', () => {
  assert.equal(getAdaptiveRecommendation({ attempts: 0 }).nextMode, 'guided');
  assert.equal(getAdaptiveRecommendation({ attempts: 2, averageScore: 60, lastSafetyEvents: 0 }).nextMode, 'guided');
  assert.equal(getAdaptiveRecommendation({ attempts: 2, averageScore: 85, lastSafetyEvents: 1 }).nextMode, 'guided');
  assert.equal(getAdaptiveRecommendation({ attempts: 2, averageScore: 78, lastSafetyEvents: 0 }).nextMode, 'independent');
  assert.equal(getAdaptiveRecommendation({ attempts: 3, averageScore: 92, lastSafetyEvents: 0 }).nextMode, 'assessment');
  const profile = updateLearnerProfileAfterSession({}, {
    status: 'completed', score: 88, grade: 'Competent', outcome: 'competent', safetyFlags: [], scenario: { id: 'qc-urgent-cbc', variant: 'guided' },
    competencies: [{ name: 'Safe release', earned: 15, max: 15, pct: 100 }], sessionId: 's1', generatedAt: NOW,
  });
  assert.equal(profile.attempts, 1);
  assert.equal(profile.completed, 1);
  assert.equal(profile.averageScore, 88);
  assert.equal(profile.competencies['Safe release'].bestPct, 100);
  assert.equal(profile.adaptive.nextMode, 'independent');
});

test('reports and state survive JSON serialization', async () => {
  const s = makeSession('identity-mismatch');
  const json = JSON.stringify(s.state);
  const restored = JSON.parse(json);
  assert.equal(getCoachHint(restored).nextActionId, 'inspect_specimen');
  const report = buildReport(s, [], []);
  const round = JSON.parse(JSON.stringify(report));
  assert.equal(round.status, 'in_progress');
  assert.equal(round.competencies.length, 6);
  assert.equal(getScenarioMeta('qc-urgent-cbc').requiredDoc.code, 'LW-QC-001');
  assert.equal(buildCompetencies(s.state).length, 6);
});
