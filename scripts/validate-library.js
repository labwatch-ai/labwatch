#!/usr/bin/env node
import { buildLibrary } from '../src/library.js';
import { QuizService } from '../src/quiz.js';

const library = buildLibrary();
const quiz = new QuizService();
const stats = quiz.stats();
let failed = false;
console.log('LabWatch content validation');
console.log('---------------------------');
console.log(`Knowledge documents: ${library.stats.documents} (expected 66)`);
console.log(`Disciplines: ${library.stats.disciplines} (expected 11)`);
console.log(`Citations: ${library.stats.citations} · unique source links: ${library.stats.uniqueSources}`);
console.log(`Words in curated learning content: ${library.stats.words}`);
console.log(`Document validation warnings: ${library.warnings.length}`);
for (const w of library.warnings.slice(0, 20)) console.log('  WARN', w);
console.log(`Benchmark MCQs: ${stats.mcq} (expected 220) · behavioural/adversarial items: ${stats.behavioral} (expected 24) · suite total ${stats.suiteTotal}`);
console.log(`Quiz loader warnings: ${stats.warnings.length}`);
for (const w of stats.warnings.slice(0, 20)) console.log('  WARN', w);
for (const d of library.stats.disciplinesDetail) {
  console.log(`  ${String(d.documents).padStart(2)} docs · ${String(d.citations).padStart(3)} citation links · ${d.name}`);
}
if (library.warnings.length) failed = true;
if (stats.warnings.length) failed = true;
if (library.stats.documents !== 66) failed = true;
if (library.stats.disciplines !== 11) failed = true;
if (stats.mcq !== 220) failed = true;
if (stats.behavioral !== 24) failed = true;
if (failed) {
  console.error('\nContent validation FAILED');
  process.exit(1);
}
console.log('\nContent validation passed.');
