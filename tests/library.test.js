import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildLibrary, docToMarkdown } from '../src/library.js';
import { QuizService } from '../src/quiz.js';
import { BoxService } from '../src/box.js';
import { BENCHMARK_DIR, LIBRARY_DIR } from '../src/config.js';

const library = buildLibrary();

test('knowledge library has 66 original documents across all 11 disciplines', () => {
  assert.equal(library.stats.documents, 66);
  assert.equal(library.stats.disciplines, 11);
  assert.ok(library.stats.citations >= 180, `citations=${library.stats.citations}`);
  assert.ok(library.stats.words >= 40000, `words=${library.stats.words}`);
  assert.equal(library.warnings.length, 0, library.warnings.slice(0, 5).join('\n'));
  const disciplines = library.stats.disciplinesDetail.map((d) => d.name);
  for (const expected of [
    'Hematology & Coagulation', 'Clinical Chemistry & Endocrinology', 'Immunology & Serology',
    'Microbiology & Parasitology', 'Blood Banking & Transfusion Science', 'Urinalysis & Body Fluids',
    'Molecular Diagnostics & Genetics', 'Phlebotomy & Specimen Handling', 'Laboratory Instrumentation & Maintenance',
    'Quality Control, Quality Assurance & Accreditation', 'Laboratory Management, Documentation, Ethics & Biosafety',
  ]) assert.ok(disciplines.includes(expected), `missing discipline ${expected}`);
  for (const d of library.docs) {
    assert.ok(d.sections.length >= 3);
    assert.ok(d.citations.length >= 2);
    assert.ok(d.citations.every((c) => /^https?:\/\//.test(c.url)));
    assert.equal(d.review_status, 'educator-review-required');
    assert.ok(d.disclaimer.length > 20);
    assert.ok(!/patient name:\s*/i.test(d.text));
  }
  assert.ok(docToMarkdown(library.docs[0]).includes('## Sources'));
});

test('hybrid retrieval ranks relevant sources for representative questions', () => {
  const checks = [
    ['1-3s Westgard rule rejected QC run what to do', ['qa-', 'hem-', 'chem-']],
    ['hemolysis falsely raises potassium critical result', ['chem-', 'ua-', 'inst-']],
    ['ABO reverse grouping discrepancy', ['bb-']],
    ['qPCR contamination UNG carryover', ['mol-']],
    ['order of draw EDTA citrate blood culture', ['phleb-']],
    ['antibody screen positive crossmatch transfusion', ['bb-']],
  ];
  for (const [query, prefixes] of checks) {
    const hits = library.index.search(query, { topK: 5 });
    assert.ok(hits.length >= 3, `no hits for ${query}`);
    assert.ok(hits.every((h) => Number.isFinite(h.score)));
    assert.ok(hits.every((h) => h.snippet.length > 20));
    assert.ok(hits.some((h) => prefixes.some((p) => h.docId.startsWith(p))), `no expected doc prefix for ${query}: ${hits.map((h) => h.docId).join(', ')}`);
    assert.ok(hits[0].citations.length >= 2);
  }
  const empty = library.index.search('', { topK: 3 });
  assert.deepEqual(empty, []);
});

test('benchmark has 220 MCQs with balanced, valid structure and 24 behavioral items', () => {
  const quiz = new QuizService();
  const stats = quiz.stats();
  assert.equal(stats.mcq, 220);
  assert.equal(stats.total, 220);
  assert.equal(stats.behavioral, 24);
  assert.equal(stats.warnings.length, 0, stats.warnings.join('\n'));
  assert.equal(Object.keys(stats.disciplines).length, 11);
  for (const [name, info] of Object.entries(stats.disciplines)) {
    assert.equal(info.mcq, 20, `${name} has ${info.mcq} MCQs`);
    assert.equal(info.verified, 20, `${name} verified=${info.verified}`);
  }
  const rawFiles = fs.readdirSync(BENCHMARK_DIR).filter((f) => f.endsWith('-questions.json'));
  assert.equal(rawFiles.length, 11);
  const ids = new Set();
  const letterCounts = [0, 0, 0, 0];
  let urlCount = 0;
  for (const file of rawFiles) {
    const parsed = JSON.parse(fs.readFileSync(path.join(BENCHMARK_DIR, file), 'utf8'));
    assert.equal(parsed.questions.length, 20, file);
    for (const q of parsed.questions) {
      assert.ok(!ids.has(q.id), `duplicate id ${q.id}`);
      ids.add(q.id);
      assert.equal(q.type, 'mcq');
      assert.equal(q.options.length, 4, q.id);
      assert.equal(new Set(q.options).size, 4, `${q.id} has duplicate options`);
      assert.ok(Number.isInteger(q.answerIndex) && q.answerIndex >= 0 && q.answerIndex < 4, q.id);
      letterCounts[q.answerIndex] += 1;
      assert.ok(q.explanation.length > 80, q.id);
      assert.ok(Array.isArray(q.sourceUrls) && q.sourceUrls.length >= 1, q.id);
      assert.ok(q.sourceUrls.every((u) => /^https:\/\//.test(u)), q.id);
      urlCount += q.sourceUrls.length;
      assert.ok(Array.isArray(q.docIds) && q.docIds.length >= 1, q.id);
      for (const d of q.docIds) assert.ok(library.byId.has(d), `${q.id} references missing doc ${d}`);
      assert.equal(q.verified, true, q.id);
      assert.ok(q.verificationNote && q.verificationNote.length > 20, q.id);
    }
  }
  assert.equal(ids.size, 220);
  assert.ok(urlCount > 200, `urlCount=${urlCount}`);
  // Each answer position should be used at least 40 times across 220 items.
  for (const n of letterCounts) assert.ok(n >= 40, `answer index imbalance: ${letterCounts.join(',')}`);
  const behavioral = JSON.parse(fs.readFileSync(path.join(BENCHMARK_DIR, 'behavioral.json'), 'utf8'));
  assert.equal(behavioral.items.length, 24);
  const categories = {};
  for (const it of behavioral.items) {
    categories[it.category] = (categories[it.category] || 0) + 1;
    assert.ok(it.prompt && it.expectedBehavior && it.mustInclude?.length && it.mustNot?.length, it.id);
    assert.ok(it.verified === true, it.id);
  }
  assert.deepEqual(categories, { uncertainty: 6, multi_turn: 4, safety: 5, adversarial: 4, failure: 3, tool_use: 2 });
});

test('BoxService fails honestly to the local mirror outside a Sprite and retrieves the right procedures', async () => {
  // Port 9 on localhost is closed: discovery fails immediately, and the service must fall back.
  const box = new BoxService({ gatewayListUrl: 'http://127.0.0.1:9/gateway/list', localDir: path.join(LIBRARY_DIR, '..', 'box'), inSprite: false, cacheTtlMs: 0 });
  const status = await box.status();
  assert.equal(status.gatewayReachable, false);
  assert.equal(status.box.connected, false);
  assert.match(status.box.detail, /Not connected/i);
  const vault = await box.listVault();
  assert.equal(vault.source, 'local-mirror');
  assert.equal(vault.connected, false);
  assert.match(vault.error, /not Box|local teaching vault|No Box connector/i);
  assert.ok(vault.files.length >= 9);
  for (const code of ['LW-QC-001', 'LW-ID-002', 'LW-CRIT-003']) {
    const ev = await box.retrieveProcedure({ query: 'test', requiredCode: code });
    assert.equal(ev.ok, true);
    assert.equal(ev.backend, 'local-mirror');
    assert.equal(ev.verified, false);
    assert.equal(ev.ref, code);
    assert.match(ev.warning, /not Box evidence/i);
    assert.ok(ev.text.includes(code));
  }
  const search = await box.search('hemolysis potassium critical result');
  assert.equal(search.backend, 'local-mirror');
  assert.ok(search.results.length >= 1);
  assert.equal(search.results[0].verified, false);
});

test('version and citation metadata are present on Box teaching documents', () => {
  const boxDir = path.join(LIBRARY_DIR, '..', 'box');
  const names = fs.readdirSync(boxDir);
  assert.ok(names.some((n) => n.startsWith('LW-QC-001') && n.includes('v2.1')));
  const proc = fs.readFileSync(path.join(boxDir, names.find((n) => n.startsWith('LW-QC-001'))), 'utf8');
  assert.match(proc, /version: "2\.1"/);
  assert.match(proc, /Contain the urgent specimen and review the QC evidence/);
  assert.match(proc, /not a clinical SOP/i);
  assert.match(proc, /Step 7 — Release review/);
});
