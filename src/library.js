import fs from 'node:fs';
import path from 'node:path';
import { LIBRARY_DIR } from './config.js';
import { countWords, normSpace } from './util.js';
import { HybridIndex } from './retrieval.js';

export const REQUIRED_DOC_FIELDS = [
  'id', 'title', 'summary', 'sections', 'key_points', 'red_flags', 'troubleshooting',
  'common_errors', 'teaching_case', 'citations', 'tags', 'version', 'updated',
  'review_status', 'disclaimer',
];

export function validateDocumentShape(doc) {
  const errors = [];
  for (const field of REQUIRED_DOC_FIELDS) {
    if (doc[field] === undefined || doc[field] === null) errors.push(`missing ${field}`);
  }
  if (doc.id && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(doc.id)) errors.push('invalid id format');
  if (!Array.isArray(doc.sections) || doc.sections.length < 3) errors.push('needs at least 3 sections');
  if (!Array.isArray(doc.citations) || doc.citations.length < 2) errors.push('needs at least 2 citations');
  if (!Array.isArray(doc.troubleshooting) || doc.troubleshooting.length < 2) errors.push('needs at least 2 troubleshooting entries');
  if (!Array.isArray(doc.common_errors) || doc.common_errors.length < 3) errors.push('needs at least 3 common errors');
  if (!Array.isArray(doc.key_points) || doc.key_points.length < 3) errors.push('needs at least 3 key points');
  if (!Array.isArray(doc.red_flags) || doc.red_flags.length < 2) errors.push('needs at least 2 red flags');
  if (!doc.teaching_case?.prompt || !doc.teaching_case?.analysis || !Array.isArray(doc.teaching_case?.lessons)) {
    errors.push('teaching_case must include prompt, analysis and lessons[]');
  }
  if (doc.review_status !== 'educator-review-required') errors.push('review_status must be educator-review-required');
  if (doc.version !== '1.0.0') errors.push('version must be 1.0.0');
  for (const c of doc.citations || []) {
    if (!/^https?:\/\//.test(c.url || '')) errors.push(`citation URL invalid: ${c.url || '(missing)'}`);
    if (!c.title || !c.publisher) errors.push('citation needs title and publisher');
  }
  return errors;
}

export function flattenDocument(doc, sourceFile) {
  const sections = Array.isArray(doc.sections) ? doc.sections : [];
  const sectionText = sections.map((s) => `${s.heading}\n${s.body}`).join('\n\n');
  const troubleshootingText = (doc.troubleshooting || []).map((t) =>
    `${t.problem}\nChecks: ${(t.checks || []).join('; ')}\nEscalate if: ${t.escalate_if || ''}`).join('\n\n');
  const caseText = doc.teaching_case
    ? `Teaching case\n${doc.teaching_case.prompt || ''}\nAnalysis: ${doc.teaching_case.analysis || ''}\nLessons: ${(doc.teaching_case.lessons || []).join('; ')}`
    : '';
  const allText = [
    doc.title, doc.subtitle || '', doc.summary || '', sectionText, troubleshootingText, caseText,
    (doc.key_points || []).join('\n'), (doc.common_errors || []).join('\n'),
    (doc.red_flags || []).join('\n'), (doc.tags || []).join(', '),
  ].filter(Boolean).join('\n\n');
  return {
    ...doc,
    source_file: sourceFile,
    sections,
    text: allText,
    word_count: countWords([doc.summary, ...sections.map((s) => s.body), ...(doc.key_points || [])].join(' ')),
  };
}

export function readLibraryFiles({ libraryDir = LIBRARY_DIR, verbose = false } = {}) {
  if (!fs.existsSync(libraryDir)) return { docs: [], warnings: [], files: [] };
  const files = fs.readdirSync(libraryDir).filter((f) => f.endsWith('.json') && !f.startsWith('_')).sort();
  const docs = [];
  const warnings = [];
  const seenIds = new Set();
  for (const file of files) {
    const full = path.join(libraryDir, file);
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(full, 'utf8'));
    } catch (err) {
      warnings.push(`${file}: invalid JSON — ${err.message}`);
      continue;
    }
    const list = Array.isArray(parsed) ? parsed : parsed.documents;
    const discipline = parsed.discipline || 'Uncategorized';
    if (!Array.isArray(list)) {
      warnings.push(`${file}: expected a documents array`);
      continue;
    }
    for (const raw of list) {
      if (!raw || !raw.id) {
        warnings.push(`${file}: document without id skipped`);
        continue;
      }
      if (seenIds.has(raw.id)) {
        warnings.push(`${file}: duplicate id ${raw.id} skipped`);
        continue;
      }
      const errors = validateDocumentShape(raw);
      if (errors.length) warnings.push(`${file} / ${raw.id}: ${errors.join('; ')}`);
      seenIds.add(raw.id);
      docs.push(flattenDocument({ ...raw, discipline: raw.discipline || discipline }, file));
    }
  }
  return { docs, warnings, files };
}

export function buildLibrary(options = {}) {
  const { docs, warnings, files } = readLibraryFiles(options);
  const index = new HybridIndex(docs, { kind: 'knowledge' });
  const disciplineMap = new Map();
  let citationCount = 0;
  let wordCount = 0;
  const sourceUrls = new Set();
  for (const doc of docs) {
    const d = disciplineMap.get(doc.discipline) || { name: doc.discipline, documents: 0, citations: 0, words: 0, levels: new Set(), sources: new Set() };
    d.documents += 1;
    d.citations += (doc.citations || []).length;
    d.words += doc.word_count;
    d.levels.add(doc.level || 'all');
    for (const c of doc.citations || []) {
      d.sources.add(c.publisher);
      sourceUrls.add(c.url);
    }
    citationCount += (doc.citations || []).length;
    wordCount += doc.word_count;
    disciplineMap.set(doc.discipline, d);
  }
  return {
    docs,
    byId: new Map(docs.map((d) => [d.id, d])),
    index,
    warnings,
    files,
    stats: {
      documents: docs.length,
      disciplines: disciplineMap.size,
      citations: citationCount,
      uniqueSources: sourceUrls.size,
      words: wordCount,
      disciplinesDetail: [...disciplineMap.values()].map((d) => ({
        name: d.name, documents: d.documents, citations: d.citations, words: d.words,
        levels: [...d.levels], publishers: [...d.sources],
      })).sort((a, b) => a.name.localeCompare(b.name)),
    },
  };
}

export function compactDoc(doc) {
  return {
    id: doc.id, discipline: doc.discipline, title: doc.title, subtitle: doc.subtitle || '',
    level: doc.level || 'all', summary: doc.summary, version: doc.version, updated: doc.updated,
    review_status: doc.review_status, tags: doc.tags || [], word_count: doc.word_count,
    citationCount: (doc.citations || []).length,
  };
}

export function sourceRef(doc, sid) {
  return {
    sid,
    type: 'knowledge',
    title: doc.title,
    subtitle: doc.subtitle || '',
    publisher: doc.citations?.[0]?.publisher || 'LabWatch knowledge library',
    url: doc.citations?.[0]?.url || '',
    docId: doc.id,
    discipline: doc.discipline,
    version: doc.version,
    updated: doc.updated,
    review_status: doc.review_status,
    citations: doc.citations || [],
    verified: true,
    verificationLabel: 'Curated knowledge library · source URL cited',
  };
}

export function docToMarkdown(doc) {
  const lines = [];
  lines.push(`# ${doc.title}`);
  if (doc.subtitle) lines.push(`*${doc.subtitle}*`);
  lines.push('');
  lines.push(`**Discipline:** ${doc.discipline}  `);
  lines.push(`**Version:** ${doc.version} · **Updated:** ${doc.updated} · **Review status:** ${doc.review_status}`);
  lines.push('');
  lines.push(`> ${doc.disclaimer}`);
  lines.push('');
  lines.push('## Summary');
  lines.push(doc.summary);
  lines.push('');
  for (const s of doc.sections || []) {
    lines.push(`## ${s.heading}`);
    lines.push(s.body);
    lines.push('');
  }
  lines.push('## Key points');
  for (const p of doc.key_points || []) lines.push(`- ${p}`);
  lines.push('');
  lines.push('## Red flags');
  for (const p of doc.red_flags || []) lines.push(`- ${p}`);
  lines.push('');
  lines.push('## Troubleshooting');
  for (const t of doc.troubleshooting || []) {
    lines.push(`### ${t.problem}`);
    for (const c of t.checks || []) lines.push(`- ${c}`);
    lines.push(`**Escalate if:** ${t.escalate_if}`);
    lines.push('');
  }
  lines.push('## Common errors');
  for (const p of doc.common_errors || []) lines.push(`- ${p}`);
  lines.push('');
  if (doc.teaching_case) {
    lines.push('## Synthetic teaching case');
    lines.push(doc.teaching_case.prompt);
    lines.push('');
    lines.push(`**Analysis:** ${doc.teaching_case.analysis}`);
    lines.push('');
    for (const l of doc.teaching_case.lessons || []) lines.push(`- ${l}`);
    lines.push('');
  }
  lines.push('## Sources');
  for (const c of doc.citations || []) {
    lines.push(`- ${c.title} — ${c.publisher}. ${c.url} (accessed ${c.accessed}). Supports: ${c.supports}`);
  }
  lines.push('');
  return lines.join('\n');
}

export function normalizeQueryForLibrary(q) {
  return normSpace(q).slice(0, 2000);
}
