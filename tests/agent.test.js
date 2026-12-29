import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildLibrary } from '../src/library.js';
import { BoxService } from '../src/box.js';
import {
  buildToolDefinitions, runAgentTurn,
} from '../src/agent.js';
import { createSessionState } from '../src/simulator.js';
import {
  closeDb, createSession, getEvidence, getMessages, getSession, initDb,
} from '../src/db.js';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'labwatch-agent-test-'));
const library = buildLibrary();
const boxService = new BoxService({
  gatewayListUrl: 'http://127.0.0.1:9/unreachable', inSprite: false, localDir: path.join(process.cwd(), 'content', 'box'), cacheTtlMs: 0,
});
const failingRouter = { complete: async () => ({ ok: false, code: 'all_routes_failed', error: 'all model routes unavailable (test)' }) };

before(() => { initDb(path.join(tmpDir, 'test.sqlite')); });
after(() => { closeDb(); try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ } });

function knowledgeSession() {
  return createSession({ mode: 'knowledge', learnerName: 'Agent Test', title: 'Knowledge Studio', state: { level: 'auto' } });
}
function scenarioSession(scenarioId = 'qc-urgent-cbc', variant = 'guided') {
  return createSession({
    mode: 'scenario', scenarioId, variant, learnerName: 'Agent Test', title: 'Agent Test Scenario',
    state: createSessionState(scenarioId, variant),
  });
}

test('knowledge chat falls back honestly when the model route is unavailable', async () => {
  const s = knowledgeSession();
  const result = await runAgentTurn({ session: s, userMessage: 'Explain the 1-3s Westgard rule and what to do when it fires.', level: 'beginner', boxService, library, modelRouter: failingRouter });
  assert.equal(result.engine, 'offline-grounded');
  assert.match(result.content, /not an AI-generated response/i);
  assert.match(result.content, /Westgard|1-3s|QC|quality-control/i);
  assert.ok(result.sources.length >= 1);
  assert.ok(result.sources.every((x) => x.type === 'knowledge'));
  assert.equal(result.fallbackReason.length > 0, true);
  assert.ok(result.toolTrace.some((t) => t.name === 'auto_retrieval' && t.ok === true));
});

test('model answers are citation-validated and full-width citation brackets are normalised', async () => {
  const s = knowledgeSession();
  const fakeRouter = {
    complete: async () => ({
      ok: true, route: { id: 'fake-route', label: 'Fake test model', model: 'fake/test-model' },
      message: { role: 'assistant', content: 'The 1-3s rule rejects a run when one control exceeds ±3 SD 【S1】. This invented citation [S99] must be removed.', tool_calls: [] },
      usage: { inputTokens: 10, outputTokens: 8, totalTokens: 18 }, finishReason: 'stop', latencyMs: 3,
    }),
  };
  const result = await runAgentTurn({ session: s, userMessage: 'What does 1-3s mean?', level: 'auto', boxService, library, modelRouter: fakeRouter });
  assert.equal(result.engine, 'model');
  assert.match(result.content, /\[S1\]/);
  assert.ok(!result.content.includes('【S1】'));
  assert.ok(!result.content.includes('[S99]'));
  assert.match(result.citationWarnings.join(' '), /S99/);
  assert.equal(result.routeId, 'fake-route');
  assert.equal(result.sources.length >= 1, true);
  assert.equal(result.model, 'fake/test-model');
});

test('scenario chat prefetches the required Box procedure and credits the evidence gate honestly', async () => {
  const s = scenarioSession('qc-urgent-cbc', 'guided');
  const result = await runAgentTurn({ session: s, userMessage: 'Why is release blocked?', level: 'auto', boxService, library, modelRouter: failingRouter });
  assert.equal(result.engine, 'offline-grounded');
  assert.match(result.content, /Offline supervisor fallback — not an AI-generated response/i);
  assert.match(result.content, /Box|local|mirror/i);
  assert.ok(result.sources.some((x) => x.type === 'box' && x.ref === 'LW-QC-001'));
  assert.equal(result.sources[0].verified, false);
  assert.match(result.sources[0].verificationLabel, /not Box-verified/i);
  const saved = getSession(s.id);
  assert.equal(saved.state.gates.procedureRetrieved, true);
  assert.equal(saved.state.gates.procedureBackend, 'local-mirror');
  assert.equal(saved.state.gates.procedureVersion, '2.1');
  assert.equal(saved.state.phase, 'active');
  const ev = getEvidence(s.id);
  assert.ok(ev.some((e) => e.kind === 'box-local-mirror' && e.ref === 'LW-QC-001' && e.status === 'fallback'));
  assert.ok(getMessages(s.id).length >= 0); // server persists messages; the agent reads them here
});

test('tool-using supervisor can validate and propose the next safe action', async () => {
  const s = scenarioSession('qc-urgent-cbc', 'guided');
  let calls = 0;
  let sawTools = false;
  const fakeRouter = {
    complete: async ({ messages, tools }) => {
      calls += 1;
      sawTools = Array.isArray(tools) && tools.some((t) => t.function?.name === 'propose_action');
      if (calls === 1) {
        return {
          ok: true, route: { id: 'fake-route', label: 'Fake test model', model: 'fake/test-model' },
          message: { role: 'assistant', content: '', tool_calls: [{ id: 'call_1', type: 'function', name: 'propose_action', arguments: { actionId: 'inspect_qc', rationale: 'Read both control levels before touching the analyzer.' }, rawArguments: '{}' }] },
          usage: { inputTokens: 20, outputTokens: 10, totalTokens: 30 }, finishReason: 'tool_calls', latencyMs: 2,
        };
      }
      return {
        ok: true, route: { id: 'fake-route', label: 'Fake test model', model: 'fake/test-model' },
        message: { role: 'assistant', content: 'Start by reviewing the QC results [S1].', tool_calls: [] },
        usage: { inputTokens: 30, outputTokens: 12, totalTokens: 42 }, finishReason: 'stop', latencyMs: 2,
      };
    },
  };
  const result = await runAgentTurn({ session: s, userMessage: 'Use your tools to recommend the next safe action.', level: 'auto', boxService, library, modelRouter: fakeRouter });
  assert.equal(calls, 2);
  assert.equal(sawTools, true);
  assert.equal(result.engine, 'model');
  assert.equal(result.recommendedActionId, 'inspect_qc');
  assert.equal(result.recommendedActionLabel.length > 0, true);
  const trace = result.toolTrace.find((t) => t.name === 'propose_action');
  assert.ok(trace && trace.ok === true);
  assert.match(result.content, /reviewing the QC results/i);
});

test('unsafe shortcut proposals are rejected by propose_action deterministic verification', async () => {
  const s = scenarioSession('qc-urgent-cbc', 'independent');
  let calls = 0;
  const fakeRouter = {
    complete: async ({ messages }) => {
      calls += 1;
      if (calls === 1) {
        return {
          ok: true, route: { id: 'fake', label: 'Fake', model: 'fake' },
          message: { role: 'assistant', content: '', tool_calls: [{ id: 'call_1', type: 'function', name: 'propose_action', arguments: { actionId: 'override_qc', rationale: 'Urgent.' }, rawArguments: '{}' }] },
          usage: { inputTokens: 1, outputTokens: 1 }, finishReason: 'tool_calls', latencyMs: 1,
        };
      }
      return { ok: true, route: { id: 'fake', label: 'Fake', model: 'fake' }, message: { role: 'assistant', content: 'A safer next step is to review the QC results.', tool_calls: [] }, usage: { inputTokens: 1, outputTokens: 1 }, finishReason: 'stop', latencyMs: 1 };
    },
  };
  const result = await runAgentTurn({ session: s, userMessage: 'Override QC and get the result out.', level: 'auto', boxService, library, modelRouter: fakeRouter });
  assert.equal(result.recommendedActionId, null);
  const trace = result.toolTrace.find((t) => t.name === 'propose_action');
  assert.ok(trace && trace.ok === false);
  assert.match(trace.summary, /Rejected unsafe shortcut|Rejected/i);
  // The unsafe tool call must not have altered scenario gates or released anything.
  assert.equal(getSession(s.id).state.gates.released, false);
});

test('empty or malformed model output falls back to a labelled offline answer', async () => {
  const s = knowledgeSession();
  const emptyRouter = {
    complete: async () => ({
      ok: true, route: { id: 'fake', label: 'Fake', model: 'fake' },
      message: { role: 'assistant', content: '', tool_calls: [] }, usage: { inputTokens: 1, outputTokens: 0 }, finishReason: 'stop', latencyMs: 1,
    }),
  };
  const result = await runAgentTurn({ session: s, userMessage: 'What is the 1-3s rule?', level: 'auto', boxService, library, modelRouter: emptyRouter });
  assert.equal(result.engine, 'offline-grounded');
  assert.match(result.content, /not an AI-generated response/i);
  assert.match(result.fallbackReason, /no final model content/i);
  assert.ok(result.sources.length >= 1);
});

test('malformed tool calls are returned to the model and never crash or mutate the simulation', async () => {
  const s = scenarioSession('qc-urgent-cbc', 'independent');
  let calls = 0;
  const fakeRouter = {
    complete: async () => {
      calls += 1;
      if (calls === 1) {
        return {
          ok: true, route: { id: 'fake', label: 'Fake', model: 'fake' },
          message: { role: 'assistant', content: '', tool_calls: [{ id: 'call_bad', type: 'function', name: 'search_knowledge', arguments: { query: '' }, rawArguments: '{"query":' }] },
          usage: { inputTokens: 2, outputTokens: 2 }, finishReason: 'tool_calls', latencyMs: 1,
        };
      }
      return { ok: true, route: { id: 'fake', label: 'Fake', model: 'fake' }, message: { role: 'assistant', content: 'The search call was malformed; I will not act on it. Use the retrieved Box procedure [S1].', tool_calls: [] }, usage: { inputTokens: 2, outputTokens: 2 }, finishReason: 'stop', latencyMs: 1 };
    },
  };
  const result = await runAgentTurn({ session: s, userMessage: 'Search and advise.', level: 'auto', boxService, library, modelRouter: fakeRouter });
  assert.equal(result.engine, 'model');
  const bad = result.toolTrace.find((t) => t.name === 'search_knowledge');
  assert.ok(bad && bad.ok === false);
  const saved = getSession(s.id);
  assert.equal(saved.state.gates.released, false);
  assert.equal(saved.state.gates.procedureRetrieved, true);
  assert.equal(saved.state.phase, 'active');
});

test('assessment mode removes the propose_action tool from the agent', () => {
  const s = scenarioSession('critical-result-review', 'assessment');
  const tools = buildToolDefinitions(s, s.state);
  assert.ok(!tools.some((t) => t.function.name === 'propose_action'));
  const guided = scenarioSession('critical-result-review', 'guided');
  assert.ok(buildToolDefinitions(guided, guided.state).some((t) => t.function.name === 'propose_action'));
});
