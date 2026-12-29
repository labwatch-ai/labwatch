import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DB_PATH } from './config.js';
import { nowIso, safeJsonParse, uid } from './util.js';

let db = null;

function ensureDir(filePath) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

export function initDb(filePath = DB_PATH) {
  ensureDir(filePath);
  db = new DatabaseSync(filePath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      mode TEXT NOT NULL,
      scenario_id TEXT,
      variant TEXT,
      learner_name TEXT NOT NULL DEFAULT 'Guest learner',
      title TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      score REAL,
      state_json TEXT NOT NULL DEFAULT '{}',
      report_json TEXT,
      duration_sec INTEGER DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      kind TEXT,
      sources_json TEXT,
      tool_trace_json TEXT,
      meta_json TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id, id);
    CREATE TABLE IF NOT EXISTS actions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL,
      action TEXT NOT NULL,
      payload_json TEXT,
      result_json TEXT,
      ok INTEGER NOT NULL DEFAULT 0,
      penalty REAL NOT NULL DEFAULT 0,
      feedback TEXT,
      state_before_json TEXT,
      state_after_json TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_actions_session ON actions(session_id, id);
    CREATE TABLE IF NOT EXISTS evidence (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      ref TEXT NOT NULL,
      title TEXT,
      version TEXT,
      backend TEXT,
      status TEXT,
      detail_json TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_evidence_session ON evidence(session_id, id);
    CREATE TABLE IF NOT EXISTS learners (
      name_key TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      profile_json TEXT NOT NULL DEFAULT '{}'
    );
    CREATE TABLE IF NOT EXISTS quiz_attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT,
      learner_name TEXT,
      discipline TEXT,
      score REAL,
      total INTEGER,
      detail_json TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ai_usage (
      day TEXT PRIMARY KEY,
      calls INTEGER NOT NULL DEFAULT 0,
      failures INTEGER NOT NULL DEFAULT 0,
      input_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS model_audit (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT,
      provider TEXT,
      model TEXT,
      ok INTEGER,
      latency_ms INTEGER,
      input_tokens INTEGER,
      output_tokens INTEGER,
      tool_calls INTEGER,
      error TEXT,
      created_at TEXT NOT NULL
    );
  `);
  return db;
}

export function getDb() {
  if (!db) throw new Error('Database not initialized');
  return db;
}

export function closeDb() {
  if (db) {
    try { db.close(); } catch { /* ignore */ }
    db = null;
  }
}

export function createSession({ mode, scenarioId = null, variant = null, learnerName = 'Guest learner', title = '', state = {} }) {
  const id = uid('sess');
  const now = nowIso();
  getDb().prepare(`
    INSERT INTO sessions (id, created_at, updated_at, mode, scenario_id, variant, learner_name, title, status, state_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, now, now, mode, scenarioId, variant, learnerName || 'Guest learner', title || mode, 'active', JSON.stringify(state));
  return getSession(id);
}

export function getSession(id) {
  const row = getDb().prepare('SELECT * FROM sessions WHERE id = ?').get(id);
  if (!row) return null;
  return rowToSession(row);
}

export function rowToSession(row) {
  return {
    id: row.id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    mode: row.mode,
    scenarioId: row.scenario_id,
    variant: row.variant,
    learnerName: row.learner_name,
    title: row.title,
    status: row.status,
    score: row.score,
    durationSec: row.duration_sec,
    state: safeJsonParse(row.state_json, {}),
    report: safeJsonParse(row.report_json, null),
  };
}

export function updateSession(id, patch = {}) {
  const current = getSession(id);
  if (!current) return null;
  const fields = [];
  const values = [];
  if (patch.state !== undefined) { fields.push('state_json = ?'); values.push(JSON.stringify(patch.state)); }
  if (patch.status !== undefined) { fields.push('status = ?'); values.push(patch.status); }
  if (patch.score !== undefined) { fields.push('score = ?'); values.push(patch.score); }
  if (patch.report !== undefined) { fields.push('report_json = ?'); values.push(patch.report === null ? null : JSON.stringify(patch.report)); }
  if (patch.durationSec !== undefined) { fields.push('duration_sec = ?'); values.push(patch.durationSec); }
  if (patch.title !== undefined) { fields.push('title = ?'); values.push(patch.title); }
  if (!fields.length) return current;
  fields.push('updated_at = ?'); values.push(nowIso());
  values.push(id);
  getDb().prepare(`UPDATE sessions SET ${fields.join(', ')} WHERE id = ?`).run(...values);
  return getSession(id);
}

export function listSessions({ mode = null, limit = 50 } = {}) {
  let rows;
  if (mode) {
    rows = getDb().prepare('SELECT * FROM sessions WHERE mode = ? ORDER BY updated_at DESC LIMIT ?').all(mode, limit);
  } else {
    rows = getDb().prepare('SELECT * FROM sessions ORDER BY updated_at DESC LIMIT ?').all(limit);
  }
  return rows.map(rowToSession);
}

export function addMessage(sessionId, { role, content, kind = 'chat', sources = null, toolTrace = null, meta = null }) {
  const now = nowIso();
  const info = getDb().prepare(`
    INSERT INTO messages (session_id, role, content, kind, sources_json, tool_trace_json, meta_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(sessionId, role, content, kind, sources ? JSON.stringify(sources) : null, toolTrace ? JSON.stringify(toolTrace) : null, meta ? JSON.stringify(meta) : null, now);
  getDb().prepare('UPDATE sessions SET updated_at = ? WHERE id = ?').run(now, sessionId);
  return { id: Number(info.lastInsertRowid), sessionId, role, content, kind, sources, toolTrace, meta, createdAt: now };
}

export function getMessages(sessionId, { limit = 100, ascending = true } = {}) {
  const rows = getDb().prepare('SELECT * FROM messages WHERE session_id = ? ORDER BY id DESC LIMIT ?').all(sessionId, limit);
  const list = rows.reverse().map((row) => ({
    id: row.id,
    role: row.role,
    content: row.content,
    kind: row.kind,
    sources: safeJsonParse(row.sources_json, []),
    toolTrace: safeJsonParse(row.tool_trace_json, []),
    meta: safeJsonParse(row.meta_json, {}),
    createdAt: row.created_at,
  }));
  return ascending ? list : list.reverse();
}

export function addAction(sessionId, { action, payload = null, result = null, ok = false, penalty = 0, feedback = '', stateBefore = null, stateAfter = null }) {
  const now = nowIso();
  const info = getDb().prepare(`
    INSERT INTO actions (session_id, action, payload_json, result_json, ok, penalty, feedback, state_before_json, state_after_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(sessionId, action, payload ? JSON.stringify(payload) : null, result ? JSON.stringify(result) : null, ok ? 1 : 0, penalty, feedback || '', stateBefore ? JSON.stringify(stateBefore) : null, stateAfter ? JSON.stringify(stateAfter) : null, now);
  return { id: Number(info.lastInsertRowid), action, ok: Boolean(ok), penalty, feedback, createdAt: now };
}

export function getActions(sessionId, limitOrOptions = 200) {
  const limit = typeof limitOrOptions === 'object' && limitOrOptions !== null ? (limitOrOptions.limit ?? 200) : limitOrOptions;
  const rows = getDb().prepare('SELECT * FROM actions WHERE session_id = ? ORDER BY id ASC LIMIT ?').all(sessionId, limit);
  return rows.map((row) => ({
    id: row.id,
    action: row.action,
    payload: safeJsonParse(row.payload_json, null),
    result: safeJsonParse(row.result_json, null),
    ok: Boolean(row.ok),
    penalty: row.penalty,
    feedback: row.feedback,
    createdAt: row.created_at,
  }));
}

export function addEvidence(sessionId, { kind, ref, title = '', version = '', backend = '', status = 'verified', detail = {} }) {
  const now = nowIso();
  const info = getDb().prepare(`
    INSERT INTO evidence (session_id, kind, ref, title, version, backend, status, detail_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(sessionId, kind, ref, title, version, backend, status, JSON.stringify(detail), now);
  getDb().prepare('UPDATE sessions SET updated_at = ? WHERE id = ?').run(now, sessionId);
  return { id: Number(info.lastInsertRowid), kind, ref, title, version, backend, status, detail, createdAt: now };
}

export function getEvidence(sessionId, limitOrOptions = 200) {
  const limit = typeof limitOrOptions === 'object' && limitOrOptions !== null ? (limitOrOptions.limit ?? 200) : limitOrOptions;
  const rows = getDb().prepare('SELECT * FROM evidence WHERE session_id = ? ORDER BY id ASC LIMIT ?').all(sessionId, limit);
  return rows.map((row) => ({
    id: row.id, kind: row.kind, ref: row.ref, title: row.title, version: row.version,
    backend: row.backend, status: row.status, detail: safeJsonParse(row.detail_json, {}), createdAt: row.created_at,
  }));
}

export function hasEvidence(sessionId, kind, ref) {
  const row = getDb().prepare('SELECT id FROM evidence WHERE session_id = ? AND kind = ? AND ref = ? LIMIT 1').get(sessionId, kind, ref);
  return Boolean(row);
}

export function learnerKey(name) {
  const clean = String(name || 'Guest learner').trim().replace(/\s+/g, ' ').slice(0, 60) || 'Guest learner';
  return clean.toLowerCase();
}

export function getLearner(name) {
  const key = learnerKey(name);
  const row = getDb().prepare('SELECT * FROM learners WHERE name_key = ?').get(key);
  if (!row) return null;
  return {
    key: row.name_key,
    displayName: row.display_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    profile: safeJsonParse(row.profile_json, {}),
  };
}

export function upsertLearner(name, updater) {
  const key = learnerKey(name);
  const displayName = String(name || 'Guest learner').trim().replace(/\s+/g, ' ').slice(0, 60) || 'Guest learner';
  const existing = getLearner(displayName);
  const now = nowIso();
  const profile = existing ? existing.profile : {};
  const next = updater ? updater(profile, existing) : profile;
  if (existing) {
    getDb().prepare('UPDATE learners SET display_name = ?, updated_at = ?, profile_json = ? WHERE name_key = ?')
      .run(displayName, now, JSON.stringify(next ?? {}), key);
  } else {
    getDb().prepare('INSERT INTO learners (name_key, display_name, created_at, updated_at, profile_json) VALUES (?, ?, ?, ?, ?)')
      .run(key, displayName, now, now, JSON.stringify(next ?? {}));
  }
  return getLearner(displayName);
}

export function recordQuizAttempt({ sessionId = null, learnerName = '', discipline = '', score = 0, total = 0, detail = {} }) {
  const now = nowIso();
  const info = getDb().prepare(`
    INSERT INTO quiz_attempts (session_id, learner_name, discipline, score, total, detail_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(sessionId, learnerName || 'Guest learner', discipline, score, total, JSON.stringify(detail), now);
  return Number(info.lastInsertRowid);
}

export function getUsageToday() {
  const day = new Date().toISOString().slice(0, 10);
  const row = getDb().prepare('SELECT * FROM ai_usage WHERE day = ?').get(day);
  return row || { day, calls: 0, failures: 0, input_tokens: 0, output_tokens: 0, updated_at: null };
}

export function incrementUsage({ calls = 1, failures = 0, inputTokens = 0, outputTokens = 0 }) {
  const day = new Date().toISOString().slice(0, 10);
  const now = nowIso();
  getDb().prepare(`
    INSERT INTO ai_usage (day, calls, failures, input_tokens, output_tokens, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(day) DO UPDATE SET
      calls = calls + excluded.calls,
      failures = failures + excluded.failures,
      input_tokens = input_tokens + excluded.input_tokens,
      output_tokens = output_tokens + excluded.output_tokens,
      updated_at = excluded.updated_at
  `).run(day, calls, failures, inputTokens, outputTokens, now);
  return getUsageToday();
}

export function auditModelCall({ sessionId, provider, model, ok, latencyMs, inputTokens, outputTokens, toolCalls, error = '' }) {
  getDb().prepare(`
    INSERT INTO model_audit (session_id, provider, model, ok, latency_ms, input_tokens, output_tokens, tool_calls, error, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(sessionId || null, provider, model, ok ? 1 : 0, latencyMs || 0, inputTokens || 0, outputTokens || 0, toolCalls || 0, error.slice(0, 1000), nowIso());
}

export function databaseStats() {
  const sessions = getDb().prepare('SELECT COUNT(*) AS n FROM sessions').get().n;
  const completed = getDb().prepare("SELECT COUNT(*) AS n FROM sessions WHERE status = 'completed'").get().n;
  const actions = getDb().prepare('SELECT COUNT(*) AS n FROM actions').get().n;
  const quizzes = getDb().prepare('SELECT COUNT(*) AS n FROM quiz_attempts').get().n;
  return { sessions, completedSessions: completed, actions, quizAttempts: quizzes };
}
