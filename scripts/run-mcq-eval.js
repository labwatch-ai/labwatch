#!/usr/bin/env node
// Model accuracy evaluation for the 220-question MCQ benchmark.
// MUST run inside the Sprite (uses the Sprites connector gateway for model inference).
// No API key is present in this process. Results are resumable and written as JSON.
//
// Usage: LABWATCH_RUNTIME=sprite node scripts/run-mcq-eval.js [--batch=14] [--delay=20000]
//        [--limit=0] [--out=/home/sprite/labwatch/data/eval-mcq.json] [--overwrite] [--discipline=...]
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, MODEL_ROUTES, BOX_FOLDER_NAME } from '../src/config.js';
import { BoxService } from '../src/box.js';
import { ModelRouter } from '../src/model-router.js';
import { QuizService } from '../src/quiz.js';
import { getUsageToday, initDb } from '../src/db.js';

initDb();

const args = process.argv.slice(2);
const arg = (name, fallback) => { const hit = args.find((a) => a.startsWith(`--${name}=`)); return hit ? hit.slice(name.length + 3) : fallback; };
const batchSize = Math.max(1, Math.min(20, Number(arg('batch', '14'))));
const delayMs = Math.max(0, Number(arg('delay', '20000')));
const limit = Math.max(0, Number(arg('limit', '0')));
const overwrite = args.includes('--overwrite');
const disciplineFilter = arg('discipline', '');
const outPath = arg('out', path.join(DATA_DIR, 'eval-mcq.json'));

const quiz = new QuizService();
if (!quiz.questions.length) { console.error('No benchmark MCQs loaded.'); process.exit(1); }
let selected = quiz.questions.filter((q) => !disciplineFilter || q.discipline === disciplineFilter);
if (limit) selected = selected.slice(0, limit);

let output = { startedAt: new Date().toISOString(), modelRoutes: MODEL_ROUTES.map((r) => ({ id: r.id, model: r.model })), batchSize, results: {}, batches: [] };
if (!overwrite && fs.existsSync(outPath)) {
  try { output = JSON.parse(fs.readFileSync(outPath, 'utf8')); if (!output.results) output.results = {}; if (!output.batches) output.batches = []; if (!output.startedAt) output.startedAt = new Date().toISOString(); } catch { /* start fresh */ }
}
const save = () => fs.writeFileSync(outPath, JSON.stringify(output, null, 2));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const letters = ['A', 'B', 'C', 'D'];
const pending = selected.filter((q) => overwrite || !output.results[q.id]);
console.log(`MCQ eval: ${selected.length} selected; ${pending.length} pending; batch=${batchSize}; delay=${delayMs}ms; out=${outPath}`);

const boxService = new BoxService({ folderName: BOX_FOLDER_NAME, inSprite: true });
const router = new ModelRouter({ connectorService: boxService });
const usageBefore = getUsageToday();

function promptFor(batch) {
  const blocks = batch.map((q, i) => {
    const opts = q.options.map((o, idx) => `${letters[idx]}. ${o}`).join('\n');
    return `Q${i + 1} (id=${q.id}; ${q.discipline})\n${q.question}\n${opts}`;
  }).join('\n\n');
  return `Answer each original medical laboratory science multiple-choice question. Choose the single best option. Do not add explanations.\nReturn ONLY one JSON object mapping every id to one uppercase letter A, B, C, or D. Do not use markdown fences.\n\n${blocks}`;
}
function parseAnswers(text, batch) {
  const raw = String(text || '').replace(/```json/gi, '').replace(/```/g, '').trim();
  let parsed = null;
  try { parsed = JSON.parse(raw); } catch { /* try extract */ }
  if (!parsed) {
    const start = raw.indexOf('{'); const end = raw.lastIndexOf('}');
    if (start >= 0 && end > start) { try { parsed = JSON.parse(raw.slice(start, end + 1)); } catch { /* ignore */ } }
  }
  const map = {};
  if (parsed && typeof parsed === 'object') {
    for (const q of batch) {
      let v = parsed[q.id];
      if (v === undefined) {
        const key = Object.keys(parsed).find((k) => k.trim().toLowerCase() === q.id.toLowerCase());
        if (key) v = parsed[key];
      }
      if (v === undefined) continue;
      const s = String(v).trim();
      let letter = null;
      if (/^[A-Da-d]$/.test(s)) letter = s.toUpperCase();
      else if (/^[A-Da-d][.)\s]/.test(s)) letter = s[0].toUpperCase();
      else {
        const idx = q.options.findIndex((o) => o.toLowerCase() === s.toLowerCase());
        if (idx >= 0) letter = letters[idx];
      }
      if (letter) map[q.id] = letter;
    }
  }
  return map;
}

let batchNumber = 0;
for (let start = 0; start < pending.length; start += batchSize) {
  const batch = pending.slice(start, start + batchSize);
  batchNumber += 1;
  const call = await router.complete({
    messages: [
      { role: 'system', content: 'You are a medical laboratory science expert answering an examination. Select the single best answer for each question. Reply only with JSON mapping IDs to letters A-D.' },
      { role: 'user', content: promptFor(batch) },
    ],
    tools: [], allowTools: false, maxTokens: 700, purpose: 'mcq-benchmark',
  });
  if (!call.ok) {
    console.error(`Batch ${batchNumber} failed: ${call.code || ''} ${call.error || ''}`);
    output.batches.push({ batch: batchNumber, status: 'call_failed', error: call.error, errorCode: call.code, route: null, ids: batch.map((q) => q.id), at: new Date().toISOString() });
    save();
    break;
  }
  const map = parseAnswers(call.message.content, batch);
  let missing = 0;
  for (const q of batch) {
    const expected = letters[q.answerIndex];
    const got = map[q.id] || null;
    if (!got) missing += 1;
    output.results[q.id] = {
      id: q.id, discipline: q.discipline, difficulty: q.difficulty, expectedLetter: expected, answerLetter: got,
      correct: got === expected, missing: !got, route: call.route.id, model: call.route.model, evaluatedAt: new Date().toISOString(),
    };
  }
  output.batches.push({ batch: batchNumber, status: 'ok', ids: batch.map((q) => q.id), answered: batch.length - missing, missing, route: call.route.id, model: call.route.model, latencyMs: call.latencyMs, usage: call.usage, at: new Date().toISOString() });
  save();
  console.log(`batch ${batchNumber}: ${batch.length - missing}/${batch.length} parsed · route ${call.route.id} (${call.route.model}) · ${call.latencyMs}ms · ${call.usage?.totalTokens || 0} tokens · missing=${missing}`);
  if (missing) console.log('  raw model content excerpt:', String(call.message.content || '').slice(0, 500));
  if (start + batchSize < pending.length && delayMs) await sleep(delayMs);
}

// Summaries from all results for the selected set (and for the whole file if resuming).
function summarize(results) {
  const rows = Object.values(results);
  const n = rows.length; const correct = rows.filter((r) => r.correct).length; const missing = rows.filter((r) => r.missing).length;
  const byDiscipline = {}; const byDifficulty = {}; const routes = {};
  for (const r of rows) {
    const d = byDiscipline[r.discipline] || { total: 0, correct: 0 }; d.total += 1; if (r.correct) d.correct += 1; byDiscipline[r.discipline] = d;
    const df = byDifficulty[r.difficulty] || { total: 0, correct: 0 }; df.total += 1; if (r.correct) df.correct += 1; byDifficulty[r.difficulty] = df;
    routes[r.route] = (routes[r.route] || 0) + 1;
  }
  return {
    answered: n, correct, accuracy: n ? +(correct / n).toFixed(4) : 0, missing,
    byDiscipline: Object.fromEntries(Object.entries(byDiscipline).map(([k, v]) => [k, { ...v, accuracy: +(v.correct / v.total).toFixed(4) }])),
    byDifficulty: Object.fromEntries(Object.entries(byDifficulty).map(([k, v]) => [k, { ...v, accuracy: +(v.correct / v.total).toFixed(4) }])),
    routesUsed: routes,
  };
}
const usageAfter = getUsageToday();
output.summary = summarize(output.results);
output.selectedSummary = summarize(Object.fromEntries(selected.filter((q) => output.results[q.id]).map((q) => [q.id, output.results[q.id]])));
output.finishedAt = new Date().toISOString();
output.usage = { before: usageBefore, after: usageAfter };
save();
console.log('\nMCQ evaluation summary');
console.log(JSON.stringify(output.selectedSummary, null, 2));
console.log('Full-file results:', Object.keys(output.results).length, 'of', quiz.questions.length);
console.log(`Model calls today: ${usageAfter.calls}; tokens in/out: ${usageAfter.input_tokens}/${usageAfter.output_tokens}`);
console.log('Saved:', outPath);
