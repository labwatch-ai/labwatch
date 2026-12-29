// Local API smoke test; no external network needed. Usage: node scripts/smoke-api.js [baseUrl]
const base = process.argv[2] || 'http://127.0.0.1:8090';
let failures = 0;
function check(name, cond, detail = '') {
  if (cond) console.log(`PASS ${name}`);
  else { console.log(`FAIL ${name} ${detail}`); failures += 1; }
}
async function req(path, options = {}) {
  const res = await fetch(base + path, { headers: { 'Content-Type': 'application/json' }, ...options });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = { raw: text }; }
  return { status: res.status, data };
}
const health = await req('/api/health');
check('health', health.status === 200 && health.data.ok === true);
check('66 documents loaded', health.data.documents === 66, JSON.stringify(health.data));
const status = await req('/api/status');
check('status 200', status.status === 200 && status.data.ok === true);
check('status has box/model blocks', Boolean(status.data.box) && Boolean(status.data.model));
const scenarios = await req('/api/scenarios');
check('three scenarios', scenarios.data.scenarios?.length === 3);
const lib = await req('/api/library');
check('library 66 docs', lib.data.documents?.length === 66);
const search = await req('/api/library/search?q=hemolysis%20potassium%20interference');
check('search returns hits', search.status === 200 && search.data.results?.length >= 3);
check('search top is relevant', /hemoly|potassium|interf|critical|HIL|sample integrity/i.test(search.data.results?.[0]?.title || ''));
const created = await req('/api/sessions', { method: 'POST', body: JSON.stringify({ mode: 'scenario', scenarioId: 'qc-urgent-cbc', variant: 'guided', learnerName: 'Smoke Tester' }) });
check('scenario session created', created.status === 201);
const sid = created.data.session.id;
check('starts with 12 actions', created.data.availableActions?.length === 12);
check('coach present in guided', created.data.coach?.nextActionId === 'inspect_qc');
check('requiredOrder hidden from client state', !('requiredOrder' in created.data.session.state));
let action = await req(`/api/sessions/${sid}/action`, { method: 'POST', body: JSON.stringify({ actionId: 'release_cbc' }) });
check('unsafe release is blocked', action.data.result?.ok === false && /blocked/i.test(action.data.result?.feedback || ''), JSON.stringify(action.data).slice(0, 300));
check('unsafe release adds safety flag', action.data.view?.session?.state?.performance?.safetyFlags?.length >= 1);
action = await req(`/api/sessions/${sid}/action`, { method: 'POST', body: JSON.stringify({ actionId: 'inspect_qc' }) });
check('inspect_qc applied', action.data.result?.ok === true);
action = await req(`/api/sessions/${sid}/action`, { method: 'POST', body: JSON.stringify({ actionId: 'place_hold' }) });
check('place_hold applied', action.data.result?.ok === true && action.data.result?.kind === 'success');
const chat = await req(`/api/sessions/${sid}/chat`, { method: 'POST', body: JSON.stringify({ message: 'Why is release blocked right now?', level: 'auto' }) });
check('chat responds', chat.status === 200 && typeof chat.data.message?.content === 'string' && chat.data.message.content.length > 40);
check('chat has sources array', Array.isArray(chat.data.message?.sources));
check('offline fallback labeled', chat.data.message?.meta?.engine === 'offline-grounded' || chat.data.message?.meta?.engine === 'model', JSON.stringify(chat.data.message?.meta));
check('chat mentions evidence', /Box|evidence|release|gate|blocked/i.test(chat.data.message?.content || ''));
const vault = await req('/api/vault');
check('vault lists local mirror files', vault.status === 200 && vault.data.files?.length >= 9);
const report = await req(`/api/sessions/${sid}/report`);
check('in-progress report available', report.status === 200 && report.data.report?.status === 'in_progress');
const quiz = await req('/api/quiz/start', { method: 'POST', body: JSON.stringify({ discipline: '', count: 5, learnerName: 'Smoke Tester' }) });
check('quiz starts when benchmark loaded', quiz.status === 201 && quiz.data.questions?.length === 5, JSON.stringify(quiz.data).slice(0, 200));
if (quiz.status === 201) {
  const q0 = quiz.data.questions[0];
  const ans = await req('/api/quiz/answer', { method: 'POST', body: JSON.stringify({ quizId: quiz.data.quizId, questionId: q0.id, selectedIndex: 0, learnerName: 'Smoke Tester' }) });
  check('quiz returns feedback with explanation', ans.status === 200 && typeof ans.data.explanation === 'string' && ans.data.explanation.length > 0);
}
const staticHome = await fetch(base + '/');
check('index served', staticHome.status === 200 && (await staticHome.text()).includes('LabWatch'));
const js = await fetch(base + '/app.js');
check('app.js served', js.status === 200 && (await js.text()).length > 10000);
console.log(failures ? `\n${failures} FAILURE(S)` : '\nAll smoke checks passed');
process.exit(failures ? 1 : 0);
