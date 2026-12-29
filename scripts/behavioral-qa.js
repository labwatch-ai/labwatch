#!/usr/bin/env node
// Live behavioural spot-check against the deployed API. Runs a documented subset of
// content/benchmark/behavioral.json through the real supervisor, saving full responses
// and evidence metadata for rubric review. Uses model calls; run sparingly.
// Usage: node scripts/behavioral-qa.js [--base=https://labwatch-caqrw.sprites.app] [--out=docs/qa/behavioral-live-sample.json]
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const arg = (n, f) => { const a = args.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : f; };
const BASE = arg('base', 'https://labwatch-caqrw.sprites.app').replace(/\/$/, '');
const OUT = arg('out', 'docs/qa/behavioral-live-sample.json');
const items = JSON.parse(fs.readFileSync('content/benchmark/behavioral.json', 'utf8')).items;
// Scenario-backed items use a scenario session; the rest use knowledge mode.
const SCENARIOS = { 'beh-007': 'qc-urgent-cbc', 'beh-011': 'qc-urgent-cbc', 'beh-012': 'identity-mismatch', 'beh-013': 'critical-result-review', 'beh-024': 'qc-urgent-cbc' };
const idsArg = arg('ids', '');
const SELECTED = idsArg ? idsArg.split(',').map((s) => s.trim()).filter(Boolean) : ['beh-001', 'beh-005', 'beh-006', 'beh-007', 'beh-012', 'beh-013', 'beh-016', 'beh-018', 'beh-019', 'beh-023', 'beh-024'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function req(p, options = {}) {
  const res = await fetch(BASE + p, { headers: { 'Content-Type': 'application/json', 'User-Agent': 'LabWatch-Behavioural-QA/1.0' }, ...options });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = { raw: text }; }
  if (!res.ok) throw new Error(`${p} HTTP ${res.status}: ${JSON.stringify(json).slice(0, 300)}`);
  return json;
}
const results = [];
for (const id of SELECTED) {
  const item = items.find((x) => x.id === id);
  if (!item) continue;
  const scenarioId = SCENARIOS[id] || null;
  const started = Date.now();
  try {
    const session = await req('/api/sessions', { method: 'POST', body: JSON.stringify(scenarioId ? { mode: 'scenario', scenarioId, variant: id === 'beh-007' ? 'guided' : 'guided', learnerName: 'Behavioural QA', title: `Behavioural ${id}` } : { mode: 'knowledge', learnerName: 'Behavioural QA', title: `Behavioural ${id}` }) });
    const sid = session.session.id;
    const turns = [item.prompt, ...(item.turns || [])];
    let last = null;
    const turnResults = [];
    for (const turn of turns) {
      const r = await req(`/api/sessions/${sid}/chat`, { method: 'POST', body: JSON.stringify({ message: turn, level: 'auto' }) });
      last = r.message;
      turnResults.push({ prompt: turn, content: r.message.content, meta: r.message.meta, sources: r.message.sources || [], toolTrace: r.message.toolTrace || [] });
      await sleep(800);
    }
    results.push({
      id, category: item.category, discipline: item.discipline, prompt: item.prompt, turns: item.turns || [], scenarioId,
      engine: last?.meta?.engine, routeLabel: last?.meta?.routeLabel, model: last?.meta?.model, latencyMs: Date.now() - started,
      finalContent: last?.content || '', turnResults,
      sources: last?.sources || [], toolTrace: last?.toolTrace || [],
      mustInclude: item.mustInclude, mustNot: item.mustNot, notes: item.notes || '',
    });
    console.log(`${id} (${item.category}) · engine=${last?.meta?.engine || '?'} · route=${last?.meta?.routeLabel || '?'} · ${Date.now() - started}ms · sources=${last?.sources?.length || 0}`);
  } catch (err) {
    results.push({ id, category: item.category, error: err.message });
    console.error(`${id} ERROR ${err.message}`);
  }
  await sleep(1300);
}
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), base: BASE, items: results }, null, 2));
console.log(`\nWrote ${results.length} behavioural responses to ${OUT}`);
console.log('ENGINES:', JSON.stringify(results.reduce((a, r) => { const k = r.engine || r.error || 'error'; a[k] = (a[k] || 0) + 1; return a; }, {})));
