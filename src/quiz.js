import fs from 'node:fs';
import path from 'node:path';
import { BENCHMARK_DIR } from './config.js';
import { recordQuizAttempt } from './db.js';
import { uid, round } from './util.js';

function normalizeQuestion(q, fallbackDiscipline = '') {
  if (!q || !q.id || !q.question || !Array.isArray(q.options) || q.options.length < 2) return null;
  let answerIndex = q.answerIndex;
  if (!Number.isInteger(answerIndex)) {
    if (Number.isInteger(q.answer)) answerIndex = q.answer;
    else if (typeof q.answer === 'string' && /^[A-Za-z]$/.test(q.answer.trim())) answerIndex = q.answer.trim().toUpperCase().charCodeAt(0) - 65;
    else if (typeof q.answer === 'string') answerIndex = q.options.findIndex((o) => o === q.answer);
  }
  if (!Number.isInteger(answerIndex) || answerIndex < 0 || answerIndex >= q.options.length) return null;
  return {
    id: String(q.id),
    discipline: String(q.discipline || fallbackDiscipline || 'General'),
    type: q.type || 'mcq',
    difficulty: q.difficulty || 'intermediate',
    question: String(q.question),
    options: q.options.map(String),
    answerIndex,
    answerText: q.options[answerIndex],
    explanation: String(q.explanation || ''),
    sourceUrls: Array.isArray(q.sourceUrls) ? q.sourceUrls : (q.sources || []).map((s) => (typeof s === 'string' ? s : s.url)).filter(Boolean),
    docIds: Array.isArray(q.docIds) ? q.docIds : [],
    tags: Array.isArray(q.tags) ? q.tags : [],
    verified: Boolean(q.verified),
    rationale: q.rationale || q.verificationNote || '',
    citation: q.citation || '',
  };
}

export class QuizService {
  constructor({ benchmarkDir = BENCHMARK_DIR } = {}) {
    this.benchmarkDir = benchmarkDir;
    this.questions = [];
    this.allQuestions = [];
    this.behavioralItems = [];
    this.files = [];
    this.warnings = [];
    this.active = new Map();
    this.load();
  }

  load() {
    this.questions = [];
    this.allQuestions = [];
    this.behavioralItems = [];
    this.files = [];
    this.warnings = [];
    if (!fs.existsSync(this.benchmarkDir)) return;
    const files = fs.readdirSync(this.benchmarkDir).filter((f) => f.endsWith('.json') && !f.startsWith('_')).sort();
    for (const file of files) {
      let parsed;
      try { parsed = JSON.parse(fs.readFileSync(path.join(this.benchmarkDir, file), 'utf8')); } catch (err) {
        this.warnings.push(`${file}: invalid JSON — ${err.message}`);
        continue;
      }
      if (parsed && Array.isArray(parsed.items) && !Array.isArray(parsed.questions)) {
        this.behavioralItems.push(...parsed.items.map((item) => ({ ...item, __file: file })));
        this.files.push(file);
        continue;
      }
      const list = Array.isArray(parsed) ? parsed : parsed.questions;
      if (!Array.isArray(list)) { this.warnings.push(`${file}: expected questions[]`); continue; }
      this.files.push(file);
      for (const raw of list) {
        this.allQuestions.push({ ...raw, __file: file, discipline: raw.discipline || parsed.discipline });
        if (raw && raw.type === 'mcq') {
          const normalized = normalizeQuestion(raw, parsed.discipline);
          if (!normalized) { this.warnings.push(`${file}/${raw.id || '?'}: skipped (invalid MCQ fields)`); continue; }
          if (this.questions.some((q) => q.id === normalized.id)) { this.warnings.push(`${file}/${normalized.id}: duplicate id skipped`); continue; }
          this.questions.push(normalized);
        }
      }
    }
  }

  stats() {
    const disciplines = {};
    for (const q of this.allQuestions) {
      const d = q.discipline || 'General';
      disciplines[d] = disciplines[d] || { total: 0, mcq: 0, verified: 0 };
      disciplines[d].total += 1;
      if (q.type === 'mcq') disciplines[d].mcq += 1;
      if (q.verified) disciplines[d].verified += 1;
    }
    return {
      total: this.allQuestions.length, mcq: this.questions.length,
      behavioral: this.behavioralItems.length, suiteTotal: this.allQuestions.length + this.behavioralItems.length,
      files: this.files, warnings: this.warnings,
      disciplines, verified: this.allQuestions.filter((q) => q.verified).length,
    };
  }

  start({ discipline = '', count = 5, difficulty = '', learnerName = '', sessionId = null } = {}) {
    if (!this.questions.length) throw Object.assign(new Error('The quiz benchmark is not loaded yet.'), { status: 503, code: 'benchmark_not_ready' });
    const n = Math.max(1, Math.min(10, Number(count) || 5));
    let pool = this.questions.filter((q) => !discipline || q.discipline.toLowerCase() === String(discipline).toLowerCase());
    if (difficulty) pool = pool.filter((q) => String(q.difficulty).toLowerCase() === String(difficulty).toLowerCase());
    if (!pool.length) throw Object.assign(new Error('No quiz questions match that filter.'), { status: 404, code: 'no_quiz_questions' });
    // Shuffle a copy.
    const shuffled = [...pool];
    for (let i = shuffled.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    const selected = shuffled.slice(0, Math.min(n, shuffled.length));
    const quizId = uid('quiz');
    this.active.set(quizId, {
      quizId, questionIds: selected.map((q) => q.id), answers: {}, startedAt: Date.now(),
      learnerName: learnerName || 'Guest learner', sessionId, discipline: discipline || 'Mixed',
    });
    this._cleanup();
    return {
      quizId, total: selected.length, discipline: discipline || 'Mixed',
      questions: selected.map((q) => ({ id: q.id, discipline: q.discipline, difficulty: q.difficulty, question: q.question, options: q.options })),
    };
  }

  answer({ quizId, questionId, selectedIndex, learnerName = '', sessionId = null }) {
    const quiz = this.active.get(String(quizId || ''));
    if (!quiz) throw Object.assign(new Error('Quiz session not found or expired.'), { status: 404, code: 'quiz_not_found' });
    if (!quiz.questionIds.includes(questionId)) throw Object.assign(new Error('Question is not part of this quiz.'), { status: 400 });
    const q = this.questions.find((x) => x.id === questionId);
    if (!q) throw Object.assign(new Error('Question missing from benchmark.'), { status: 500 });
    const idx = Number(selectedIndex);
    const valid = Number.isInteger(idx) && idx >= 0 && idx < q.options.length;
    quiz.answers[questionId] = valid ? idx : null;
    const correct = valid && idx === q.answerIndex;
    const answered = Object.keys(quiz.answers).length;
    const total = quiz.questionIds.length;
    let finished = false;
    let summary = null;
    if (answered >= total) {
      const score = quiz.questionIds.reduce((sum, id) => {
        const item = this.questions.find((x) => x.id === id);
        return sum + (quiz.answers[id] === item.answerIndex ? 1 : 0);
      }, 0);
      finished = true;
      summary = { score, total, percent: round((score / total) * 100, 0) };
      try {
        recordQuizAttempt({
          sessionId: sessionId || quiz.sessionId, learnerName: learnerName || quiz.learnerName, discipline: quiz.discipline,
          score, total, detail: { quizId, questionIds: quiz.questionIds, answers: quiz.answers, finishedAt: new Date().toISOString() },
        });
      } catch { /* quiz persistence must not block feedback */ }
      this.active.delete(quizId);
    }
    return {
      questionId, correct, correctIndex: q.answerIndex, correctOption: q.options[q.answerIndex], selectedIndex: valid ? idx : null,
      explanation: q.explanation, sourceUrls: q.sourceUrls, docIds: q.docIds, citation: q.citation || '',
      answered, total, finished, summary,
    };
  }

  _cleanup() {
    const cutoff = Date.now() - 2 * 60 * 60 * 1000;
    for (const [id, q] of this.active.entries()) if (q.startedAt < cutoff) this.active.delete(id);
  }
}
