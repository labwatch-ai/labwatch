import crypto from 'node:crypto';
import { tokenize, expandQuery, makeSnippet } from './tokenize.js';
import { round } from './util.js';

const DIMS = 512;
const BM25_K1 = 1.45;
const BM25_B = 0.72;

function fnv1a(str, seed = 0x811c9dc5) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function hashFeature(feature) {
  const h = fnv1a(feature);
  const idx = h % DIMS;
  const sign = (h & 0x100) ? -1 : 1;
  return [idx, sign];
}

function l2normalize(vec) {
  let sum = 0;
  for (const v of vec) sum += v * v;
  const n = Math.sqrt(sum) || 1;
  for (let i = 0; i < vec.length; i += 1) vec[i] /= n;
  return vec;
}

function addVec(target, source, weight) {
  for (let i = 0; i < target.length; i += 1) target[i] += source[i] * weight;
}

function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i += 1) s += a[i] * b[i];
  return s;
}

/**
 * Lightweight hybrid retrieval:
 *  - BM25 over original + concept-expanded query tokens
 *  - deterministic hashed embedding ("concept vector") over unigrams, bigrams and
 *    controlled-vocabulary synonym expansions, weighted by corpus IDF
 *  - field boost for title/tags/key-points
 *  - section-level reranking for evidence selection
 *
 * It uses no external embedding API and no model download, so it is fast, free and
 * reproducible. It is lexical/concept-based rather than a transformer embedding;
 * LabWatch describes it that way in the UI and evaluation report.
 */
export class HybridIndex {
  constructor(docs, { kind = 'knowledge' } = {}) {
    this.kind = kind;
    this.docs = docs;
    this.N = docs.length;
    this._df = new Map();
    this._entries = [];
    this._vectorCache = new Map();
    for (const doc of docs) {
      const entry = this._prepareDoc(doc);
      this._entries.push(entry);
      for (const term of entry.counts.keys()) {
        this._df.set(term, (this._df.get(term) || 0) + 1);
      }
    }
    this._avgdl = this._entries.reduce((a, e) => a + e.length, 0) / Math.max(1, this.N);
    // Build vectors only after document frequencies are complete.
    for (const entry of this._entries) {
      this._vectorCache.set(entry.doc.id, this._buildVector(entry.tokens, false));
    }
  }

  _idf(term) {
    const df = this._df.get(term) || 0;
    return Math.log(1 + (this.N - df + 0.5) / (df + 0.5));
  }

  _fields(doc) {
    const title = String(doc.title || '');
    const tags = Array.isArray(doc.tags) ? doc.tags.join(' ') : String(doc.tags || '');
    const keyPoints = Array.isArray(doc.key_points) ? doc.key_points.join(' ') : '';
    const summary = String(doc.summary || '');
    const body = String(doc.text || doc.body || '');
    const fieldText = `${title} ${tags} ${keyPoints} ${summary}`.toLowerCase();
    return { title, tags, keyPoints, summary, body, fieldText };
  }

  _prepareDoc(doc) {
    const tokens = tokenize(doc.text || doc.body || '', { keepStopwords: false });
    const counts = new Map();
    for (const t of tokens) counts.set(t, (counts.get(t) || 0) + 1);
    const sectionPrepared = (doc.sections || []).map((s, i) => {
      const toks = tokenize(`${s.heading} ${s.body}`);
      return { i, heading: s.heading || '', body: s.body || '', tokens: toks, set: new Set(toks) };
    });
    return {
      doc,
      tokens,
      counts,
      length: tokens.length || 1,
      fields: this._fields(doc),
      sectionPrepared,
    };
  }

  _buildVector(tokens, isQuery) {
    const vec = new Array(DIMS).fill(0);
    if (!tokens.length) return vec;
    const counts = new Map();
    for (const t of tokens) counts.set(t, (counts.get(t) || 0) + 1);
    // unigrams
    for (const [term, tf] of counts) {
      const w = (1 + Math.log(tf)) * this._idf(term) * (isQuery ? 1 : 1);
      const [i, sign] = hashFeature(`u:${term}`);
      vec[i] += sign * w;
    }
    // bigrams add a small amount of phrase sensitivity
    for (let n = 0; n < tokens.length - 1; n += 1) {
      const [i, sign] = hashFeature(`b:${tokens[n]}_${tokens[n + 1]}`);
      vec[i] += sign * 0.45;
    }
    // controlled-vocabulary concept expansion
    const expanded = expandQuery([...new Set(tokens)]);
    const original = new Set(tokens);
    for (const term of expanded) {
      if (original.has(term)) continue;
      const w = this._idf(term) * 0.28;
      const [i, sign] = hashFeature(`u:${term}`);
      vec[i] += sign * w;
    }
    return l2normalize(vec);
  }

  _bm25(entry, tokens, idfBoost = 1) {
    let score = 0;
    for (const term of tokens) {
      const tf = entry.counts.get(term) || 0;
      if (!tf) continue;
      const idf = this._idf(term) * idfBoost;
      const denom = tf + BM25_K1 * (1 - BM25_B + BM25_B * (entry.length / this._avgdl));
      score += idf * ((tf * (BM25_K1 + 1)) / denom);
    }
    return score;
  }

  _sectionCoverage(entry, uniqueQuery) {
    if (!entry.sectionPrepared.length) return { coverage: 0, best: null };
    let best = null;
    let bestScore = -1;
    let bestCoverage = 0;
    const q = [...uniqueQuery].filter((t) => t.length > 1);
    for (const s of entry.sectionPrepared) {
      if (!q.length) break;
      let hits = 0;
      let headingHits = 0;
      const headingTokens = new Set(tokenize(s.heading));
      for (const t of q) {
        if (s.set.has(t)) hits += 1;
        if (headingTokens.has(t)) headingHits += 1;
      }
      const coverage = hits / q.length;
      const score = coverage + headingHits * 0.12;
      if (score > bestScore) {
        bestScore = score;
        bestCoverage = coverage;
        best = s;
      }
    }
    return { coverage: bestCoverage, best };
  }

  search(query, { topK = 5, discipline = null, level = null } = {}) {
    const baseTokens = tokenize(query);
    const unique = new Set(baseTokens);
    if (!baseTokens.length) return [];
    const expanded = expandQuery([...unique]);
    const extra = expanded.filter((t) => !unique.has(t));
    const qvec = this._buildVector(baseTokens, true);
    const qLower = String(query || '').toLowerCase().replace(/\s+/g, ' ').trim();

    const raw = [];
    for (const entry of this._entries) {
      const doc = entry.doc;
      if (discipline && String(doc.discipline || '').toLowerCase() !== String(discipline).toLowerCase()) continue;
      const bm = this._bm25(entry, [...unique]) + this._bm25(entry, extra, 0.45);
      const cos = dot(qvec, this._vectorCache.get(doc.id));
      const { coverage, best } = this._sectionCoverage(entry, unique);
      const fieldTokens = new Set(tokenize(entry.fields.fieldText));
      let fieldHits = 0;
      for (const t of unique) if (fieldTokens.has(t)) fieldHits += 1;
      const field = unique.size ? fieldHits / unique.size : 0;
      const phrase = qLower.length > 5 && entry.fields.title.toLowerCase().includes(qLower) ? 0.15
        : (qLower.length > 8 && entry.fields.body.toLowerCase().includes(qLower) ? 0.08 : 0);
      const levelBoost = level && doc.level && (doc.level === level || doc.level === 'all') ? 0.015 : 0;
      // Raw blended score before normalization; weights tuned for interpretability.
      const blended = 0.56 * bm + 0.36 * cos + 1.6 * field + 1.1 * coverage + phrase;
      raw.push({ entry, bm, cos, field, coverage, phrase, blended, best, levelBoost });
    }
    const maxBlended = Math.max(...raw.map((r) => r.blended), 0.0001);
    for (const r of raw) {
      const normalized = r.blended / maxBlended;
      const rerank = 0.72 * normalized + 0.24 * r.coverage + 0.04 * r.field;
      r.score = round(rerank, 4);
      r.bm25 = round(r.bm, 3);
      r.vector = round(r.cos, 3);
      r.fieldBoost = round(r.field, 3);
      r.sectionCoverage = round(r.coverage, 3);
    }
    raw.sort((a, b) => b.score - a.score || b.bm - a.bm);
    return raw.slice(0, topK).map((r) => {
      const doc = r.entry.doc;
      const section = r.best?.body || '';
      let snippet = section
        ? makeSnippet(section, baseTokens, 420)
        : makeSnippet(doc.summary || doc.text || '', baseTokens, 420);
      if (!snippet) snippet = makeSnippet(doc.summary || doc.text || '', baseTokens, 420);
      const evidenceLevel = r.score >= 0.72 ? 'high' : r.score >= 0.5 ? 'moderate' : r.score >= 0.3 ? 'limited' : 'weak';
      return {
        docId: doc.id,
        title: doc.title,
        discipline: doc.discipline || '',
        summary: doc.summary || '',
        version: doc.version || '1.0.0',
        updated: doc.updated || '',
        sectionHeading: r.best?.heading || '',
        snippet,
        matchedSections: doc.sections || [],
        citations: doc.citations || [],
        tags: doc.tags || [],
        kind: this.kind,
        score: r.score,
        scores: {
          bm25: r.bm25, vector: r.vector, fieldBoost: r.fieldBoost,
          sectionCoverage: r.sectionCoverage, exactPhrase: Boolean(r.phrase),
        },
        confidence: evidenceLevel,
      };
    });
  }
}

export function rankBoxFiles(files, query, topK = 4) {
  const docs = files.map((f) => ({
    id: f.id,
    title: f.name,
    summary: f.snippetBase || f.text.slice(0, 500),
    text: `${f.name}\n${f.text}`,
    sections: [{ heading: f.name, body: f.text }],
    tags: f.tags || [],
    citations: [],
    version: f.version || '1',
    updated: f.modifiedAt || '',
    discipline: 'Box teaching vault',
  }));
  if (!docs.length) return [];
  const idx = new HybridIndex(docs, { kind: 'box' });
  return idx.search(query, { topK }).map((r) => {
    const file = files.find((f) => f.id === r.docId);
    return {
      ...r,
      fileId: file.id,
      filename: file.name,
      version: file.version || '1',
      modifiedAt: file.modifiedAt || '',
      size: file.size || 0,
    };
  });
}

export function checksum(text) {
  return crypto.createHash('sha256').update(String(text ?? '')).digest('hex').slice(0, 12);
}
