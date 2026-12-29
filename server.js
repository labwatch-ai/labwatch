import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  APP_VERSION, BUILD_NAME, CONTENT_DIR, DAILY_MODEL_CALL_LIMIT, DISCLAIMER, HOST, MODEL, MODEL_ROUTES,
  PER_SESSION_CHAT_LIMIT, PORT, PUBLIC_DIR, ROOT,
} from './src/config.js';
import {
  addAction, addEvidence, addMessage, databaseStats, getActions, getEvidence, getLearner, getMessages,
  getSession, getUsageToday, initDb, listSessions, recordQuizAttempt, updateSession, upsertLearner, closeDb,
} from './src/db.js';
import {
  buildLibrary, compactDoc, docToMarkdown, sourceRef,
} from './src/library.js';
import { BoxService } from './src/box.js';
import { ModelRouter } from './src/model-router.js';
import { runAgentTurn } from './src/agent.js';
import {
  SCENARIO_META, applyAction, buildReport, computeScore, getAdaptiveRecommendation, getAvailableActions,
  getCoachHint, getScenarioMeta, getScenarioSummaries, updateLearnerProfileAfterSession,
} from './src/simulator.js';
import { QuizService } from './src/quiz.js';
import { reportToMarkdown } from './src/report.js';
import { readJsonBody, sendJson, sendText, log, nowIso, uid, truncate } from './src/util.js';

const library = buildLibrary();
initDb();
const boxService = new BoxService();
const modelRouter = new ModelRouter({ connectorService: boxService, routes: MODEL_ROUTES, dailyLimit: DAILY_MODEL_CALL_LIMIT });
const quiz = new QuizService();
const STARTED_AT = Date.now();

log('info', 'labwatch_startup', {
  version: APP_VERSION, build: BUILD_NAME, documents: library.stats.documents, disciplines: library.stats.disciplines,
  libraryWarnings: library.warnings.length, benchmarkQuestions: quiz.stats().total,
  modelRoutes: MODEL_ROUTES.map((r) => `${r.id}:${r.model}`),
});

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.woff2': 'font/woff2', '.map': 'application/json',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.vtt': 'text/vtt; charset=utf-8', '.zip': 'application/zip',
};

function sanitizeName(name) {
  return String(name ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().replace(/\s+/g, ' ').slice(0, 60) || 'Guest learner';
}

function publicSession(session) {
  const copy = { ...session };
  if (copy.state?.scenarioId) {
    copy.state = structuredClone(copy.state);
    delete copy.state.requiredOrder;
  }
  return copy;
}

function publicScenarioMeta(meta) {
  if (!meta) return null;
  const copy = structuredClone(meta);
  delete copy.requiredOrder;
  delete copy.competencies;
  delete copy.actions;
  if (copy.requiredDoc) delete copy.requiredDoc.searchQuery;
  copy.actions = meta.actions.map((a) => ({
    id: a.id, label: a.label, shortLabel: a.shortLabel, group: a.group, kind: a.kind,
    description: a.description, options: a.options || null,
  }));
  return copy;
}

function publicActions(state) {
  return getAvailableActions(state).map((a) => ({
    id: a.id, label: a.label, shortLabel: a.shortLabel, group: a.group, kind: a.kind,
    description: a.description, options: a.options || null, completed: a.completed,
  }));
}

function sessionView(session) {
  if (!session) return null;
  const meta = session.scenarioId ? getScenarioMeta(session.scenarioId, session.variant) : null;
  return {
    session: publicSession(session),
    scenario: publicScenarioMeta(meta),
    availableActions: meta ? publicActions(session.state) : [],
    coach: session.state?.scenarioId ? getCoachHint(session.state) : null,
    messages: getMessages(session.id, { limit: 120 }),
    actions: getActions(session.id, { limit: 250 }),
    evidence: getEvidence(session.id, { limit: 250 }),
    report: session.report || null,
  };
}

function compactSessionSummary(session) {
  return {
    id: session.id, mode: session.mode, scenarioId: session.scenarioId, variant: session.variant,
    title: session.title, learnerName: session.learnerName, status: session.status, score: session.score,
    createdAt: session.createdAt, updatedAt: session.updatedAt, durationSec: session.durationSec,
    grade: session.report?.grade || null, order: session.report?.scenario?.order || null,
    safetyEvents: session.report?.safetyFlags?.length || 0,
  };
}

function safeBoxStatus(status) {
  return {
    connected: Boolean(status.box?.connected),
    label: status.box?.label || 'Box connector unavailable',
    detail: status.box?.detail || '',
    gatewayReachable: Boolean(status.gatewayReachable),
    gatewayError: status.gatewayError || null,
    checkedAt: status.checkedAt,
  };
}

async function getPublicStatus({ force = false } = {}) {
  const [boxStatus, modelStatus] = await Promise.all([
    boxService.status({ force }),
    modelRouter.status({ force }),
  ]);
  return {
    ok: true, checkedAt: nowIso(), version: APP_VERSION, build: BUILD_NAME,
    runtime: { inSprite: Boolean(boxService.inSprite), uptimeSec: Math.round((Date.now() - STARTED_AT) / 1000) },
    box: safeBoxStatus(boxStatus),
    model: {
      connected: modelStatus.connected, activeRoute: modelStatus.activeRoute,
      routes: modelStatus.routes, usage: modelStatus.usage, dailyLimit: modelStatus.dailyLimit,
      remainingCalls: modelStatus.remainingCalls, detail: modelStatus.detail,
      compactPrimaryModel: MODEL_ROUTES[0]?.model, gatewayError: modelStatus.gatewayError || null,
    },
    library: {
      documents: library.stats.documents, disciplines: library.stats.disciplines, citations: library.stats.citations,
      uniqueSources: library.stats.uniqueSources, words: library.stats.words,
    },
    benchmark: quiz.stats(), database: databaseStats(), disclaimer: DISCLAIMER,
  };
}

function routeMatch(pathname, pattern) {
  const pp = pattern.split('/');
  const p = pathname.split('/');
  if (pp.length !== p.length) return null;
  const params = {};
  for (let i = 0; i < pp.length; i += 1) {
    if (pp[i].startsWith(':')) params[pp[i].slice(1)] = decodeURIComponent(p[i]);
    else if (pp[i] !== p[i]) return null;
  }
  return params;
}

function serveStatic(req, res, pathname) {
  let rel = pathname === '/' ? '/index.html' : pathname;
  if (rel === '/favicon.ico') {
    res.writeHead(204, { 'Cache-Control': 'public, max-age=86400' });
    res.end();
    return true;
  }
  if (rel.endsWith('/')) rel += 'index.html';
  rel = rel.replace(/\\/g, '/');
  const safeRel = path.normalize(rel).replace(/^(\.\.[/\\])+/, '');
  const full = path.resolve(PUBLIC_DIR, `.${safeRel.startsWith('/') ? safeRel : `/${safeRel}`}`);
  if (!full.startsWith(PUBLIC_DIR + path.sep) && full !== PUBLIC_DIR) return false;
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return false;
  const ext = path.extname(full).toLowerCase();
  const size = fs.statSync(full).size;
  const baseHeaders = {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=120',
    'X-Content-Type-Options': 'nosniff',
    'Accept-Ranges': 'bytes',
  };
  // Byte-range support lets browsers stream and seek the hosted demo video.
  const range = req.headers.range;
  if (range && /^bytes=\d*-\d*$/.test(range)) {
    const [startStr, endStr] = range.replace('bytes=', '').split('-');
    let start = startStr === '' ? Math.max(0, size - Number(endStr || 0)) : Number(startStr);
    let end = startStr === '' || endStr === '' ? size - 1 : Math.min(Number(endStr), size - 1);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) {
      res.writeHead(416, { ...baseHeaders, 'Content-Range': `bytes */${size}`, 'Content-Length': 0 });
      res.end();
      return true;
    }
    const chunk = Buffer.alloc(end - start + 1);
    const fd = fs.openSync(full, 'r');
    try { fs.readSync(fd, chunk, 0, chunk.length, start); } finally { fs.closeSync(fd); }
    res.writeHead(206, { ...baseHeaders, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': chunk.length });
    if (req.method === 'HEAD') res.end(); else res.end(chunk);
    return true;
  }
  if (size > 25 * 1024 * 1024) {
    // Large media: stream instead of buffering the whole file in memory.
    res.writeHead(200, { ...baseHeaders, 'Content-Length': size });
    if (req.method === 'HEAD') { res.end(); return true; }
    const stream = fs.createReadStream(full);
    stream.on('error', () => res.destroy());
    stream.pipe(res);
    return true;
  }
  const data = fs.readFileSync(full);
  res.writeHead(200, { ...baseHeaders, 'Content-Length': data.length });
  if (req.method === 'HEAD') res.end(); else res.end(data);
  return true;
}

function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; media-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
}

function friendlyError(err) {
  if (err?.status && err.status < 500) return err.message || 'Request failed';
  return 'Something went wrong. Please try again.';
}

async function handleApi(req, res, url) {
  const { pathname, searchParams } = url;
  const method = req.method || 'GET';

  if (method === 'GET' && pathname === '/api/health') {
    return sendJson(res, 200, {
      ok: true, version: APP_VERSION, build: BUILD_NAME, uptimeSec: Math.round((Date.now() - STARTED_AT) / 1000),
      documents: library.stats.documents, benchmarks: quiz.stats().total, timestamp: nowIso(),
    });
  }

  if (method === 'GET' && pathname === '/api/status') {
    return sendJson(res, 200, await getPublicStatus({ force: searchParams.get('refresh') === '1' }));
  }

  if (method === 'GET' && pathname === '/api/scenarios') {
    return sendJson(res, 200, { scenarios: getScenarioSummaries(), variants: [
      { id: 'guided', label: 'Guided training', description: 'Coach highlights the next verified step and explains why.' },
      { id: 'independent', label: 'Independent simulated shift', description: 'No step-by-step coach. The supervisor chat and safety engine still help.' },
      { id: 'assessment', label: 'Assessment mode', description: 'No coach or action hints. The competency report records your decisions.' },
    ] });
  }

  if (method === 'GET' && pathname === '/api/library') {
    return sendJson(res, 200, {
      stats: library.stats, warnings: library.warnings,
      documents: library.docs.map(compactDoc),
    });
  }

  if (method === 'GET' && pathname === '/api/library/search') {
    const q = String(searchParams.get('q') || '').trim();
    if (!q) return sendJson(res, 400, { error: 'q is required' });
    const hits = library.index.search(q, {
      topK: Math.min(12, Math.max(1, Number(searchParams.get('limit') || 5))),
      discipline: searchParams.get('discipline') || null,
      level: searchParams.get('level') || null,
    });
    return sendJson(res, 200, {
      query: q, retrieval: 'hybrid BM25 + hashed concept vector + section reranking (no neural embedding API)',
      results: hits.map((h) => ({ ...h, citationCount: (h.citations || []).length })),
    });
  }

  let params = routeMatch(pathname, '/api/library/doc/:id');
  if (method === 'GET' && params) {
    const doc = library.byId.get(params.id);
    if (!doc) return sendJson(res, 404, { error: 'Document not found' });
    const { text, ...rest } = doc;
    return sendJson(res, 200, { document: rest, markdown: docToMarkdown(doc) });
  }

  if (method === 'GET' && pathname === '/api/vault/document') {
    const fileId = searchParams.get('fileId') || null;
    const code = searchParams.get('code') || null;
    const filename = searchParams.get('filename') || null;
    if (!fileId && !code && !filename) return sendJson(res, 400, { error: 'fileId, code or filename is required' });
    try {
      const doc = await boxService.getDocument({ fileId, code, filename });
      return sendJson(res, 200, {
        document: {
          ref: doc.ref, filename: doc.filename, version: doc.version, backend: doc.backend, verified: doc.verified,
          modifiedAt: doc.modifiedAt, warning: doc.warning, fileId: doc.fileId || '',
        },
        markdown: doc.text,
      });
    } catch (err) {
      return sendJson(res, err.status || 502, { error: err.message || 'Document could not be retrieved.' });
    }
  }

  if (method === 'GET' && pathname === '/api/vault') {
    const vault = await boxService.listVault({ refresh: searchParams.get('refresh') === '1' });
    const sessionId = searchParams.get('sessionId');
    return sendJson(res, 200, {
      source: vault.source, connected: vault.connected, folderName: vault.folderName || boxService.folderName,
      error: vault.error || null, files: vault.files,
      evidence: sessionId ? getEvidence(sessionId, { limit: 100 }) : [],
      note: vault.source === 'box'
        ? 'These files are read live from the LabWatch Teaching Vault in Box through the Fly.io Sprites connector.'
        : 'Box is unavailable in this runtime. These files are the bundled local teaching mirror and are not Box-verified.',
    });
  }

  if (method === 'GET' && pathname === '/api/profile') {
    const name = sanitizeName(searchParams.get('name') || '');
    const learner = getLearner(name);
    const profile = learner?.profile || { attempts: 0, completed: 0, averageScore: 0, competencies: {}, scenarioHistory: [] };
    const history = listSessions({ limit: 200 }).filter((s) => s.learnerName.toLowerCase() === name.toLowerCase()).slice(0, 40).map(compactSessionSummary);
    return sendJson(res, 200, { name, profile, adaptive: getAdaptiveRecommendation(profile), history, known: Boolean(learner) });
  }

  if (method === 'GET' && pathname === '/api/sessions') {
    const mode = searchParams.get('mode') || null;
    const learner = searchParams.get('learner') || null;
    let sessions = listSessions({ mode, limit: Math.min(100, Number(searchParams.get('limit') || 40)) });
    if (learner) sessions = sessions.filter((s) => s.learnerName.toLowerCase() === sanitizeName(learner).toLowerCase());
    return sendJson(res, 200, { sessions: sessions.map(compactSessionSummary) });
  }

  if (method === 'POST' && pathname === '/api/sessions') {
    const body = await readJsonBody(req);
    const mode = body.mode === 'knowledge' ? 'knowledge' : 'scenario';
    const learnerName = sanitizeName(body.learnerName);
    if (mode === 'knowledge') {
      const session = (await import('./src/db.js')).createSession({ mode: 'knowledge', learnerName, title: 'Knowledge Studio', state: { level: ['auto', 'beginner', 'advanced'].includes(body.level) ? body.level : 'auto' } });
      return sendJson(res, 201, sessionView(session));
    }
    const scenarioId = String(body.scenarioId || '');
    const meta = SCENARIO_META.find((m) => m.id === scenarioId);
    if (!meta) return sendJson(res, 400, { error: 'Unknown scenarioId' });
    const variant = ['guided', 'independent', 'assessment'].includes(body.variant) ? body.variant : 'guided';
    const state = (await import('./src/simulator.js')).createSessionState(scenarioId, variant);
    const session = (await import('./src/db.js')).createSession({ mode: 'scenario', scenarioId, variant, learnerName, title: meta.title, state });
    return sendJson(res, 201, sessionView(session));
  }

  params = routeMatch(pathname, '/api/sessions/:id');
  if (method === 'GET' && params) {
    const session = getSession(params.id);
    if (!session) return sendJson(res, 404, { error: 'Session not found' });
    return sendJson(res, 200, sessionView(session));
  }

  params = routeMatch(pathname, '/api/sessions/:id/action');
  if (method === 'POST' && params) {
    const session = getSession(params.id);
    if (!session) return sendJson(res, 404, { error: 'Session not found' });
    if (session.mode !== 'scenario') return sendJson(res, 400, { error: 'Actions are only available in simulated scenarios.' });
    const body = await readJsonBody(req);
    const actionId = String(body.actionId || '');
    if (!actionId) return sendJson(res, 400, { error: 'actionId is required' });
    const stateBefore = structuredClone(session.state);
    const result = await applyAction(session, actionId, body.payload || {}, {
      retrieveBoxProcedure: (args) => boxService.retrieveProcedure(args),
    });
    for (const ev of result.evidence || []) {
      addEvidence(session.id, {
        kind: ev.kind, ref: ev.ref, title: ev.title, version: ev.version, backend: ev.backend, status: ev.status, detail: ev.detail || {},
      });
    }
    const penaltyApplied = Math.max(0, Number(result.state.performance?.penalties || 0) - Number(stateBefore.performance?.penalties || 0));
    addAction(session.id, {
      action: actionId, payload: body.payload || null, result: { ok: result.ok, status: result.status, kind: result.kind },
      ok: result.ok, penalty: penaltyApplied, feedback: result.feedback || '',
      stateBefore, stateAfter: result.state,
    });
    const durationSec = Math.round((Date.now() - new Date(session.createdAt).getTime()) / 1000);
    updateSession(session.id, { state: result.state, score: result.score, durationSec });
    let updated = getSession(session.id);
    if (result.completed) {
      const actions = getActions(session.id);
      const evidence = getEvidence(session.id);
      const report = buildReport({ ...updated, durationSec }, actions, evidence);
      updated = updateSession(session.id, { status: 'completed', report, score: result.score, durationSec });
      if (updated) {
        upsertLearner(updated.learnerName, (profile) => updateLearnerProfileAfterSession(profile, report));
      }
    }
    return sendJson(res, 200, {
      result: {
        ok: result.ok, status: result.status, kind: result.kind, feedback: result.feedback,
        score: result.score, scoreDelta: result.scoreDelta, completed: result.completed, actionId: result.actionId,
      },
      view: sessionView(updated),
    });
  }

  params = routeMatch(pathname, '/api/sessions/:id/chat');
  if (method === 'POST' && params) {
    let session = getSession(params.id);
    if (!session) return sendJson(res, 404, { error: 'Session not found' });
    const body = await readJsonBody(req);
    const message = String(body.message || '').trim();
    if (!message) return sendJson(res, 400, { error: 'message is required' });
    if (message.length > 4000) return sendJson(res, 400, { error: 'message is too long (4000 characters max)' });
    const level = ['auto', 'beginner', 'advanced'].includes(body.level) ? body.level : 'auto';
    const priorUserMessages = getMessages(session.id, { limit: 200 }).filter((m) => m.role === 'user').length;
    if (priorUserMessages >= PER_SESSION_CHAT_LIMIT) {
      return sendJson(res, 429, { error: `This conversation reached its ${PER_SESSION_CHAT_LIMIT}-message limit. Start a new chat to continue.` });
    }
    let turn;
    try {
      turn = await runAgentTurn({
        session, userMessage: message, level, boxService, library, modelRouter,
        actions: getActions(session.id), evidence: getEvidence(session.id),
      });
    } catch (err) {
      addMessage(session.id, { role: 'user', content: message, kind: 'chat' });
      log('error', 'agent_turn_failed', { error: err.message, stack: err.stack?.slice(0, 1000) });
      return sendJson(res, 500, { error: 'The supervisor could not complete that turn. The simulator remains available and safe.' });
    }
    addMessage(session.id, { role: 'user', content: message, kind: 'chat' });
    session = getSession(session.id);
    const meta = {
      engine: turn.engine, model: turn.model, routeId: turn.routeId, routeLabel: turn.routeLabel,
      usage: turn.usage, latencyMs: turn.latencyMs, fallbackReason: turn.fallbackReason, citationWarnings: turn.citationWarnings,
      recommendedActionId: turn.recommendedActionId, recommendedActionLabel: turn.recommendedActionLabel,
      boxBackends: turn.boxBackends || [], level, modelCallsRemaining: Math.max(0, DAILY_MODEL_CALL_LIMIT - getUsageToday().calls),
    };
    const assistant = addMessage(session.id, {
      role: 'assistant', content: turn.content, kind: turn.engine === 'model' ? 'chat' : 'fallback',
      sources: turn.sources, toolTrace: turn.toolTrace, meta,
    });
    session = getSession(session.id);
    return sendJson(res, 200, {
      userMessage: { role: 'user', content: message, createdAt: nowIso() },
      message: assistant,
      view: sessionView(session),
    });
  }

  params = routeMatch(pathname, '/api/sessions/:id/report');
  if (method === 'GET' && params) {
    const session = getSession(params.id);
    if (!session) return sendJson(res, 404, { error: 'Session not found' });
    if (session.mode !== 'scenario') return sendJson(res, 400, { error: 'Reports are available for simulated shifts.' });
    const report = session.report || buildReport(session, getActions(session.id), getEvidence(session.id));
    return sendJson(res, 200, { report });
  }

  params = routeMatch(pathname, '/api/sessions/:id/report.md');
  if (method === 'GET' && params) {
    const session = getSession(params.id);
    if (!session) return sendJson(res, 404, { error: 'Session not found' });
    if (session.mode !== 'scenario') return sendJson(res, 400, { error: 'Reports are available for simulated shifts.' });
    const report = session.report || buildReport(session, getActions(session.id), getEvidence(session.id));
    const md = reportToMarkdown(report);
    return sendText(res, 200, md, 'text/markdown; charset=utf-8', {
      'Content-Disposition': `attachment; filename="labwatch-report-${session.id.slice(-8)}.md"`,
    });
  }

  params = routeMatch(pathname, '/api/sessions/:id/archive-report');
  if (method === 'POST' && params) {
    const session = getSession(params.id);
    if (!session) return sendJson(res, 404, { error: 'Session not found' });
    if (session.mode !== 'scenario' || !session.report) return sendJson(res, 400, { error: 'Complete a simulated shift before archiving its report.' });
    try {
      const md = reportToMarkdown(session.report);
      const result = await boxService.archiveReport({ sessionId: session.id, learnerName: session.learnerName, scenarioTitle: session.report.scenario.title, markdown: md });
      addEvidence(session.id, {
        kind: 'box-report-archive', ref: result.filename, title: result.filename, version: 'report', backend: 'box', status: 'verified',
        detail: { folderName: result.folderName, fileId: result.fileId, note: 'Simulated competency report archived to Box via Sprites connector' },
      });
      return sendJson(res, 200, result);
    } catch (err) {
      return sendJson(res, 503, { error: err.message || 'Box archive failed' });
    }
  }

  if (method === 'POST' && pathname === '/api/quiz/start') {
    const body = await readJsonBody(req);
    try {
      const quizSession = quiz.start({
        discipline: body.discipline || '', count: body.count || 5, difficulty: body.difficulty || '',
        learnerName: sanitizeName(body.learnerName), sessionId: body.sessionId || null,
      });
      return sendJson(res, 201, quizSession);
    } catch (err) {
      return sendJson(res, err.status || 500, { error: err.message, code: err.code || 'quiz_error' });
    }
  }

  if (method === 'POST' && pathname === '/api/quiz/answer') {
    const body = await readJsonBody(req);
    try {
      const result = quiz.answer({
        quizId: body.quizId, questionId: body.questionId, selectedIndex: body.selectedIndex,
        learnerName: sanitizeName(body.learnerName), sessionId: body.sessionId || null,
      });
      return sendJson(res, 200, result);
    } catch (err) {
      return sendJson(res, err.status || 500, { error: err.message, code: err.code || 'quiz_error' });
    }
  }

  // Public, non-secret diagnostics about retrieval quality & benchmark status.
  if (method === 'GET' && pathname === '/api/evidence/box-status') {
    const status = await boxService.status({ force: true });
    return sendJson(res, 200, {
      connected: Boolean(status.box?.connected), gatewayReachable: status.gatewayReachable,
      detail: status.box?.detail, error: status.gatewayError,
    });
  }

  return sendJson(res, 404, { error: 'API route not found' });
}

const server = http.createServer(async (req, res) => {
  setSecurityHeaders(res);
  let url;
  try { url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`); }
  catch { return sendJson(res, 400, { error: 'Invalid URL' }); }
  try {
    if (url.pathname.startsWith('/api/')) {
      if (req.method === 'POST') {
        const len = Number(req.headers['content-length'] || 0);
        if (len > 1_000_000) return sendJson(res, 413, { error: 'Request body too large' });
      }
      await handleApi(req, res, url);
      return;
    }
    if (!['GET', 'HEAD'].includes(req.method || 'GET')) return sendText(res, 405, 'Method not allowed');
    if (serveStatic(req, res, url.pathname)) return;
    // SPA fallback (hash-based UI, but keep friendly paths usable).
    if (!path.extname(url.pathname)) {
      const data = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'));
      res.writeHead(200, { 'Content-Type': MIME['.html'], 'Content-Length': data.length, 'Cache-Control': 'no-cache' });
      res.end(req.method === 'HEAD' ? undefined : data);
      return;
    }
    return sendText(res, 404, 'Not found');
  } catch (err) {
    const status = Number(err.status) || 500;
    if (status >= 500) log('error', 'request_failed', { method: req.method, path: url.pathname, error: err.message, stack: err.stack?.slice(0, 1200) });
    if (!res.headersSent) sendJson(res, status, { error: status >= 500 ? friendlyError(err) : err.message });
    else res.end();
  }
});

server.listen(PORT, HOST, () => {
  log('info', 'labwatch_listening', { host: HOST, port: PORT, version: APP_VERSION });
});

function shutdown(signal) {
  log('info', 'labwatch_shutdown', { signal });
  server.close(() => { try { closeDb(); } catch { /* ignore */ } process.exit(0); });
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
