#!/usr/bin/env node
// Offline, deterministic benchmark harness (no model calls).
// Evaluates: benchmark integrity, source metadata, gold-document retrieval quality,
// and optionally live URL reachability (`--check-urls`).
// Usage: node scripts/run-benchmark.js [--check-urls] [--out=path]
import fs from 'node:fs';
import path from 'node:path';
import { BENCHMARK_DIR, DATA_DIR, LIBRARY_DIR } from '../src/config.js';
import { buildLibrary } from '../src/library.js';
import { QuizService } from '../src/quiz.js';

const args = process.argv.slice(2);
const checkUrls = args.includes('--check-urls');
const outArg = args.find((a) => a.startsWith('--out='));
const outPath = outArg ? outArg.slice(6) : path.join(DATA_DIR, 'benchmark-offline.json');
const library = buildLibrary();
const quiz = new QuizService();
const rawFiles = fs.readdirSync(BENCHMARK_DIR).filter((f) => f.endsWith('-questions.json')).sort();
const mcq = [];
for (const file of rawFiles) {
  const parsed = JSON.parse(fs.readFileSync(path.join(BENCHMARK_DIR, file), 'utf8'));
  for (const q of parsed.questions) mcq.push({ ...q, __file: file });
}
const behavioral = JSON.parse(fs.readFileSync(path.join(BENCHMARK_DIR, 'behavioral.json'), 'utf8')).items;

// ---------- structural integrity ----------
const integrity = { errors: [], warnings: [] };
const ids = new Set();
const byDiscipline = {};
const byDifficulty = {};
const answerIndexCounts = [0, 0, 0, 0];
const sourceUrls = new Set();
const docRefs = new Set();
for (const q of mcq) {
  const err = (m) => integrity.errors.push(`${q.id}: ${m}`);
  if (ids.has(q.id)) err('duplicate id'); ids.add(q.id);
  if (q.type !== 'mcq') err('type is not mcq');
  if (!Array.isArray(q.options) || q.options.length !== 4) err('needs exactly 4 options');
  if (new Set(q.options).size !== 4) err('duplicate options');
  if (!Number.isInteger(q.answerIndex) || q.answerIndex < 0 || q.answerIndex > 3) err('invalid answerIndex');
  else answerIndexCounts[q.answerIndex] += 1;
  if (!q.explanation || q.explanation.length < 80) err('explanation too short');
  if (!q.verified) err('not marked verified');
  if (!q.verificationNote || q.verificationNote.length < 20) err('missing verificationNote');
  if (!Array.isArray(q.sourceUrls) || !q.sourceUrls.length) err('no sourceUrls');
  for (const u of q.sourceUrls || []) { if (!/^https:\/\//.test(u)) err(`non-https source ${u}`); else sourceUrls.add(u); }
  if (!Array.isArray(q.docIds) || !q.docIds.length) err('no docIds');
  for (const d of q.docIds || []) { docRefs.add(d); if (!library.byId.has(d)) err(`missing library doc ${d}`); }
  byDiscipline[q.discipline] = byDiscipline[q.discipline] || { total: 0, foundational: 0, intermediate: 0, advanced: 0 };
  byDiscipline[q.discipline].total += 1;
  byDiscipline[q.discipline][q.difficulty] = (byDiscipline[q.discipline][q.difficulty] || 0) + 1;
  byDifficulty[q.difficulty] = (byDifficulty[q.difficulty] || 0) + 1;
}
const expectedDisciplines = library.stats.disciplinesDetail.map((d) => d.name);
for (const d of expectedDisciplines) {
  if (!byDiscipline[d] || byDiscipline[d].total !== 20) integrity.errors.push(`${d}: expected 20 MCQs, found ${byDiscipline[d]?.total || 0}`);
}
for (const [i, n] of answerIndexCounts.entries()) if (n < 40) integrity.warnings.push(`answer index ${i} used only ${n} times`);
if (behavioral.length !== 24) integrity.errors.push(`behavioral suite has ${behavioral.length} items, expected 24`);
const behaviouralCats = {};
for (const item of behavioral) {
  behaviouralCats[item.category] = (behaviouralCats[item.category] || 0) + 1;
  if (!item.prompt || !item.expectedBehavior || !item.mustInclude?.length || !item.mustNot?.length || !item.verified) integrity.errors.push(`${item.id}: incomplete behavioural item`);
}
const libraryCitations = library.docs.flatMap((d) => d.citations.map((c) => c.url));

// ---------- retrieval quality ----------
function evaluateRetrieval(topK = 5) {
  const rows = [];
  const perDiscipline = {};
  let mrrSum = 0;
  for (const q of mcq) {
    const hits = library.index.search(q.question, { topK });
    const idsHit = hits.map((h) => h.docId);
    const rank = idsHit.findIndex((id) => q.docIds.includes(id));
    const hitAt1 = rank === 0;
    const hitAt3 = rank >= 0 && rank < 3;
    const hitAt5 = rank >= 0;
    const reciprocal = rank >= 0 ? 1 / (rank + 1) : 0;
    mrrSum += reciprocal;
    rows.push({ id: q.id, discipline: q.discipline, difficulty: q.difficulty, goldDocIds: q.docIds, topDocIds: idsHit, rank: rank >= 0 ? rank + 1 : null, hitAt1, hitAt3, hitAt5, top1: hits[0] ? { docId: hits[0].docId, title: hits[0].title, score: hits[0].score } : null });
    const d = perDiscipline[q.discipline] || { total: 0, hitAt1: 0, hitAt3: 0, hitAt5: 0 };
    d.total += 1; if (hitAt1) d.hitAt1 += 1; if (hitAt3) d.hitAt3 += 1; if (hitAt5) d.hitAt5 += 1;
    perDiscipline[q.discipline] = d;
  }
  const n = rows.length;
  const summary = {
    questions: n, topK,
    hitAt1: +(rows.filter((r) => r.hitAt1).length / n).toFixed(4),
    hitAt3: +(rows.filter((r) => r.hitAt3).length / n).toFixed(4),
    hitAt5: +(rows.filter((r) => r.hitAt5).length / n).toFixed(4),
    mrr: +(mrrSum / n).toFixed(4),
    missesAt5: rows.filter((r) => !r.hitAt5),
    perDiscipline,
  };
  return { summary, rows };
}
const retrieval = evaluateRetrieval(5);

// ---------- optional URL reachability ----------
async function checkUrl(url) {
  const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 15_000);
  try {
    const res = await fetch(url, { redirect: 'follow', signal: ctrl.signal, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; LabWatch-QA/1.0; +https://labwatch-caqrw.sprites.app)' } });
    clearTimeout(timer);
    return { url, status: res.status, ok: res.status >= 200 && res.status < 400, protected: [401, 403, 429].includes(res.status) };
  } catch (err) {
    clearTimeout(timer);
    return { url, status: null, ok: false, error: `${err.name}: ${err.message}`.slice(0, 160) };
  }
}
let urlCheck = null;
if (checkUrls) {
  const urls = [...new Set([...sourceUrls, ...libraryCitations])];
  const results = [];
  let index = 0;
  async function worker() { while (index < urls.length) { const i = index++; results.push(await checkUrl(urls[i])); } }
  await Promise.all(Array.from({ length: 8 }, () => worker()));
  const ok = results.filter((r) => r.ok).length;
  const protectedCount = results.filter((r) => !r.ok && r.protected).length;
  const failed = results.filter((r) => !r.ok && !r.protected);
  urlCheck = { checked: results.length, ok, protected: protectedCount, failed: failed.length, failures: failed, results };
}

const report = {
  generatedAt: new Date().toISOString(), mode: 'offline deterministic (no model calls)',
  retrievalDescription: 'Hybrid BM25 + hashed concept vector + section rerank; retrieval index uses only the curated LabWatch library.',
  library: { documents: library.stats.documents, disciplines: library.stats.disciplines, citations: library.stats.citations },
  benchmark: {
    mcq: mcq.length, behavioural: behavioral.length, suiteTotal: mcq.length + behavioral.length,
    disciplinesWith20: expectedDisciplines.filter((d) => byDiscipline[d]?.total === 20).length,
    byDiscipline, byDifficulty, answerIndexCounts, uniqueSourceUrls: sourceUrls.size,
    uniqueDocIdsReferenced: docRefs.size, libraryDocsCoveredByBenchmark: `${docRefs.size}/${library.stats.documents}`,
    behaviouralCategories: behaviouralCats, quizLoaderWarnings: quiz.stats().warnings,
  },
  integrity,
  retrieval: retrieval.summary,
  retrievalFailuresAt5: retrieval.summary.missesAt5,
  valueCoverage: {
    mcqWithGoldInTop5: retrieval.summary.hitAt5,
    retrievalRowsSavedSeparately: true,
  },
  sourceUrlCheck: urlCheck ? { checked: urlCheck.checked, ok: urlCheck.ok, protected: urlCheck.protected, failed: urlCheck.failed, failures: urlCheck.failures } : 'not run (pass --check-urls)',
};
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify({ ...report, retrievalRows: retrieval.rows, sourceUrlResults: urlCheck?.results || null }, null, 2));
console.log('LabWatch offline benchmark evaluation');
console.log('=====================================');
console.log(`MCQs: ${mcq.length} · behavioural items: ${behavioral.length} · suite total: ${report.benchmark.suiteTotal}`);
console.log(`Disciplines with 20 MCQs: ${report.benchmark.disciplinesWith20}/${expectedDisciplines.length}`);
console.log(`Answer index counts: ${answerIndexCounts.join(' / ')}`);
console.log(`Library docs referenced: ${docRefs.size}/${library.stats.documents} · unique benchmark source URLs: ${sourceUrls.size}`);
console.log(`Integrity errors: ${integrity.errors.length} · warnings: ${integrity.warnings.length}`);
for (const e of integrity.errors.slice(0, 10)) console.log('  ERROR', e);
console.log(`Retrieval hit@1: ${(retrieval.summary.hitAt1 * 100).toFixed(1)}% · hit@3: ${(retrieval.summary.hitAt3 * 100).toFixed(1)}% · hit@5: ${(retrieval.summary.hitAt5 * 100).toFixed(1)}% · MRR: ${retrieval.summary.mrr}`);
console.log('Per-discipline hit@3:');
for (const [d, v] of Object.entries(retrieval.summary.perDiscipline)) console.log(`  ${(v.hitAt3 / v.total * 100).toFixed(0).padStart(3)}% (${v.hitAt3}/${v.total}) · hit@1 ${(v.hitAt1 / v.total * 100).toFixed(0)}% · ${d}`);
if (retrieval.summary.missesAt5.length) {
  console.log(`Retrieval misses at top-5: ${retrieval.summary.missesAt5.length}`);
  for (const m of retrieval.summary.missesAt5.slice(0, 12)) console.log(`  ${m.id} gold=${m.goldDocIds.join(',')} top=${m.topDocIds.slice(0, 3).join(',')}`);
}
if (urlCheck) console.log(`Source URL check: ${urlCheck.checked} checked · ${urlCheck.ok} OK · ${urlCheck.protected} bot-protected (401/403/429) · ${urlCheck.failed} failed`);
console.log(`Report written to ${outPath}`);
if (integrity.errors.length) process.exit(1);
