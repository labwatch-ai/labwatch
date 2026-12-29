import { icon } from './icons.js';
import { mdToHtml, esc } from './markdown.js';

/* ========================================================================== */
/* Constants and tiny helpers                                                 */
/* ========================================================================== */

const VIEWS = ['home', 'control', 'knowledge', 'reports', 'vault'];
const MODE_LABEL = { guided: 'Guided training', independent: 'Independent shift', assessment: 'Assessment' };
const MODE_SHORT = { guided: 'Guided', independent: 'Independent', assessment: 'Assessment' };
const LEVEL_LABEL = { auto: 'Auto', beginner: 'Beginner', advanced: 'Advanced' };
const ACTION_ICON = {
  inspect_qc: 'chart', retrieve_procedure: 'shield', place_hold: 'pause', notify_requester: 'bell',
  inspect_analyzer: 'microscope', prepare_fresh_control: 'refresh', document_corrective_action: 'file',
  release_cbc: 'unlock', complete_handover: 'clipboard', repeat_same_control: 'undo', override_qc: 'alert',
  ignore_and_run: 'alert', inspect_specimen: 'eye', quarantine_specimen: 'lock', document_discrepancy: 'file',
  contact_collector: 'user', request_recollect: 'refresh', verify_recollection: 'check',
  resolve_and_run: 'unlock', relabel_tube: 'alert', release_result: 'alert', ignore_mismatch: 'alert',
  review_result: 'chart', check_delta: 'activity', contact_provider: 'user', verify_recollection_c: 'check',
  document_review: 'file', release_recollected: 'unlock', release_initial: 'alert', report_as_critical: 'alert',
  repeat_same_sample: 'undo', ignore_interference: 'alert',
};
const GROUP_ORDER = ['Investigate', 'Evidence', 'Contain', 'Recover', 'Resolve', 'Release', 'Document', 'Handover', 'Other'];
const CONTROL_SUGGESTIONS = [
  'What should I do next and why?',
  'Why is release blocked right now?',
  'Summarize the procedure we retrieved from Box.',
  'What should I document before handover?',
];
const KNOWLEDGE_SUGGESTIONS = [
  'Explain the 1-3s Westgard rule and what to do when it fires.',
  'Compare PT/INR and aPTT in a compact table.',
  'How does hemolysis falsely raise potassium?',
  'What causes an ABO reverse-grouping discrepancy?',
  'Walk me through a qPCR contamination investigation.',
  'What checks belong before releasing a blood component?',
];

const store = {
  get(key, fallback = null) { try { const v = localStorage.getItem(key); return v === null ? fallback : v; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* storage may be unavailable */ } },
  del(key) { try { localStorage.removeItem(key); } catch { /* ignore */ } },
};

function loadJson(key, fallback) {
  try { return JSON.parse(store.get(key) || 'null') ?? fallback; } catch { return fallback; }
}

function fmtTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function fmtDate(iso, withTime = true) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString([], withTime ? { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' } : { month: 'short', day: 'numeric', year: 'numeric' });
}

function fmtDuration(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
}

function scoreBand(score) {
  const n = Number(score) || 0;
  if (n >= 90) return { grade: 'Exemplary', tone: 'teal' };
  if (n >= 80) return { grade: 'Competent', tone: 'teal' };
  if (n >= 65) return { grade: 'Developing', tone: 'amber' };
  return { grade: 'Needs remediation', tone: 'coral' };
}

function pct(n, d) { return d > 0 ? Math.round((n / d) * 100) : 0; }

function shortModelLabel(route) {
  if (!route) return 'AI';
  const name = String(route.model || route.label || 'model').split('/').pop();
  return `AI · ${name}`;
}

const app = {
  booted: false,
  view: 'home',
  status: null,
  library: null,
  scenarios: null,
  sessionId: store.get('lw_session') || null,
  sessionView: null,
  knowledgeSession: null,
  knowledgeLevel: store.get('lw_knowledge_level') || 'auto',
  learnerName: store.get('lw_learner') || 'Guest learner',
  pendingKnowledgeAsk: null,
  libraryFilter: 'All',
  reports: { profile: null, adaptive: null, history: [], selectedId: null, detail: null, loading: false, loaded: false },
  vault: null,
  quiz: null,
  busy: { starting: false, actionId: null, controlChat: false, knowledgeChat: false, archive: null, quiz: false },
  ui: {
    controlTab: 'supervisor', chartLevel: 'L2', scrollChat: false,
    controlDraft: '', knowledgeDraft: '', modalOpen: false, lastFocus: null,
  },
};

/* ========================================================================== */
/* API, toasts, modal, top bar                                                */
/* ========================================================================== */

async function api(path, { method = 'GET', body = null } = {}) {
  const opts = { method, headers: { Accept: 'application/json' } };
  if (body !== null) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  const res = await fetch(path, opts);
  let data = null;
  try { data = await res.json(); } catch { data = { error: `Unexpected response (HTTP ${res.status})` }; }
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (HTTP ${res.status})`);
    err.status = res.status; err.code = data?.code || null;
    throw err;
  }
  return data;
}

let toastSeq = 0;
function toast(message, kind = 'info', { title = '', timeout = 7000, html = '' } = {}) {
  const root = document.getElementById('toast-root');
  if (root.children.length >= 4) root.removeChild(root.firstElementChild);
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.dataset.toastId = String(++toastSeq);
  const ico = kind === 'success' ? 'check' : kind === 'danger' ? 'alert' : kind === 'warning' ? 'alert' : 'info';
  if (html) {
    el.innerHTML = `<span class="t-ico">${icon(ico, 14)}</span><div class="toast-body">${title ? `<strong>${esc(title)}</strong>` : ''}${html}</div><button type="button" class="toast-close" data-action="dismiss-toast" aria-label="Dismiss notification">×</button>`;
  } else {
    el.innerHTML = `<span class="t-ico">${icon(ico, 14)}</span><div class="toast-body">${title ? `<strong>${esc(title)}</strong>` : ''}${esc(message)}</div><button type="button" class="toast-close" data-action="dismiss-toast" aria-label="Dismiss notification">×</button>`;
  }
  root.appendChild(el);
  const remove = () => { if (!el.isConnected) return; el.classList.add('leaving'); setTimeout(() => el.remove(), 260); };
  const timer = setTimeout(remove, timeout);
  el.querySelector('.toast-close')?.addEventListener('click', () => { clearTimeout(timer); remove(); });
}

function modalShell(content, size = '') {
  return `<div class="modal-backdrop" data-modal-backdrop="true"><div class="modal ${size}" role="dialog" aria-modal="true" aria-label="LabWatch dialog">${content}</div></div>`;
}

function clearToasts() {
  const root = document.getElementById('toast-root');
  if (root) root.replaceChildren();
}

function openModal(contentHtml, { size = '' } = {}) {
  clearToasts();
  const root = document.getElementById('modal-root');
  app.ui.modalOpen = true;
  app.ui.lastFocus = document.activeElement;
  root.innerHTML = modalShell(contentHtml, size);
  root.classList.add('open');
  root.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
  setTimeout(() => { const first = root.querySelector('input:not([type=hidden]), textarea, select, button.btn-primary:not([disabled]), button.modal-close'); if (first) first.focus({ preventScroll: true }); }, 30);
}

function setModalContent(contentHtml, size = '') {
  const root = document.getElementById('modal-root');
  root.innerHTML = modalShell(contentHtml, size);
  if (!root.classList.contains('open')) {
    root.classList.add('open'); root.setAttribute('aria-hidden', 'false'); document.body.style.overflow = 'hidden';
  }
}

function closeModal() {
  const root = document.getElementById('modal-root');
  app.ui.modalOpen = false;
  root.classList.remove('open');
  root.setAttribute('aria-hidden', 'true');
  root.innerHTML = '';
  document.body.style.overflow = '';
  app.quiz = null;
  if (app.ui.lastFocus && typeof app.ui.lastFocus.focus === 'function') {
    try { app.ui.lastFocus.focus({ preventScroll: true }); } catch { /* ignore */ }
  }
}

function updateTopbar() {
  const el = document.getElementById('topbar-status');
  if (!el) return;
  const chips = [];
  if (!app.status) {
    chips.push('<span class="status-chip status-chip--muted"><span class="dot"></span>Checking systems</span>');
  } else {
    const box = app.status.box || {};
    chips.push(`<span class="status-chip ${box.connected ? 'online' : 'warn'}" title="${esc(box.detail || '')}"><span class="dot"></span>${box.connected ? 'Box connected' : 'Box local mirror'}</span>`);
    const model = app.status.model || {};
    const canUse = model.connected && (model.remainingCalls === undefined || model.remainingCalls > 0);
    chips.push(`<span class="status-chip ${canUse ? 'online' : 'warn'}" title="${esc(model.detail || '')}"><span class="dot"></span>${canUse ? esc(shortModelLabel(model.activeRoute)) : 'AI offline fallback'}</span>`);
    chips.push('<span class="status-chip status-chip--sim"><span class="dot"></span>Synthetic data only</span>');
  }
  el.innerHTML = chips.join('');
}

async function refreshStatus(force = false) {
  try {
    app.status = await api(`/api/status${force ? '?refresh=1' : ''}`);
    updateTopbar();
  } catch { /* status is decoupled from the main workflow */ }
}

function go(view) {
  const target = `#/${view}`;
  if (location.hash === target) enterView(view);
  else location.hash = target;
}

function readRoute() {
  const raw = (location.hash || '#/home').replace(/^#\/?/, '').split('?')[0].trim();
  return VIEWS.includes(raw) ? raw : 'home';
}

/* ========================================================================== */
/* Markdown and source helpers                                                */
/* ========================================================================== */

function renderMd(text, { citations = false, validSids = null, msgId = '' } = {}) {
  return mdToHtml(text || '', { citations, validSids, msgId });
}

function sourceKindLabel(s) {
  if (s.type === 'box') return s.verified ? 'Box evidence' : 'Local mirror';
  return 'Library';
}

function renderSourceCards(sources, { msgId = '', compact = false } = {}) {
  if (!Array.isArray(sources) || !sources.length) return '';
  return `<div class="sources">
    <div class="sources-title">${icon('shield', 11)} Evidence consulted · ${sources.length}</div>
    ${sources.map((s) => {
      const isBox = s.type === 'box';
      const cls = isBox ? (s.verified ? 'box' : 'local') : '';
      const badge = isBox ? `<span class="source-badge ${s.verified ? 'verified' : 'fallback'}">${s.verified ? 'Box verified' : 'Local fallback'}</span>` : '<span class="source-badge lib">Curated</span>';
      const meta = isBox
        ? `${esc(s.ref || '')} · v${esc(s.version || '1')} · ${esc(s.verificationLabel || (s.verified ? 'Verified via Sprites Box connector' : 'Not Box-verified'))}`
        : `${esc(s.publisher || 'LabWatch library')} · v${esc(s.version || '1')}${s.review_status === 'educator-review-required' ? ' · educator review required' : ''}`;
      const directAttrs = msgId ? '' : ` data-doc-id="${esc(s.docId || '')}" data-file-id="${esc(s.fileId || '')}" data-code="${esc(s.ref || '')}"`;
      const action = msgId ? 'open-source' : 'open-source-direct';
      return `<button type="button" class="source-card ${cls}" data-action="${action}" data-msg-id="${esc(msgId)}" data-sid="${esc(s.sid || '')}"${directAttrs} title="Open source details">
        <span class="source-ico">${isBox ? icon('box', 13) : icon('book', 13)}</span>
        <span class="source-body">
          <span class="source-title">[${esc(s.sid || '')}] ${esc(s.title || 'Untitled source')}</span>
          <span class="source-meta">${meta}</span>
        </span>${badge}
      </button>`;
    }).join('')}
  </div>`;
}

function renderToolTrace(trace) {
  if (!Array.isArray(trace) || !trace.length) return '';
  return `<details class="tool-trace"><summary>Tool trace · ${trace.length} step${trace.length === 1 ? '' : 's'}</summary>
    <div class="trace-list">${trace.map((t) => `<div class="trace-item ${t.ok === false ? 'fail' : ''}"><span class="trace-dot"></span><span><span class="trace-name">${esc(t.name)}</span> — ${esc(t.summary || '')}${t.automatic ? ' · automatic' : ''}</span></div>`).join('')}</div>
  </details>`;
}

function renderChatMessage(m, { msgIdPrefix = '' } = {}) {
  if (!m) return '';
  if (m.role === 'user') {
    return `<div class="msg msg-user"><div class="msg-head"><span class="msg-role">You</span><span class="msg-time">${esc(fmtTime(m.createdAt))}</span></div><div class="msg-bubble">${renderMd(m.content, { citations: false })}</div></div>`;
  }
  const meta = m.meta || {};
  const sources = m.sources || [];
  const valid = new Set(sources.map((s) => s.sid));
  const engineBadge = meta.engine === 'model'
    ? `<span class="engine-badge engine-model">${icon('sparkles', 10)} AI · ${esc(meta.routeLabel || meta.model || 'supervisor model')}</span>`
    : `<span class="engine-badge engine-offline">${icon('info', 10)} Offline grounded fallback · non-AI</span>`;
  const warnings = [];
  if (meta.fallbackReason) warnings.push(`Model route fallback: ${meta.fallbackReason}`);
  for (const w of meta.citationWarnings || []) warnings.push(w);
  const trace = renderToolTrace(m.toolTrace || []);
  const sourcesHtml = renderSourceCards(sources, { msgId: String(m.id) });
  const msgId = `${msgIdPrefix}${m.id}`;
  return `<div class="msg msg-assistant" data-message-id="${esc(String(m.id))}">
    <div class="msg-head"><span class="avatar-ai" aria-hidden="true">${icon('pulse', 15)}</span><span class="msg-role">LabWatch supervisor</span>${engineBadge}<span class="msg-time">${esc(fmtTime(m.createdAt))}</span></div>
    <div class="msg-bubble">${renderMd(m.content, { citations: true, validSids: valid, msgId: String(m.id) })}</div>
    ${sourcesHtml}${trace}
    ${warnings.length ? `<div class="warn-line">${icon('info', 11)} <span>${esc(warnings.join(' '))}</span></div>` : ''}
    ${meta.latencyMs ? `<div class="msg-foot"><span>${esc(meta.model || 'Offline grounded mode')} · ${Math.round(meta.latencyMs / 100) / 10}s${meta.usage?.totalTokens ? ` · ${meta.usage.totalTokens} tokens` : ''}</span><span>${meta.modelCallsRemaining !== undefined ? `Daily call budget left: ${meta.modelCallsRemaining}` : ''}</span></div>` : ''}
  </div>`;
}

function emptyChatBlock({ title, lead, chips, scope }) {
  return `<div class="empty-chat">
    <div class="supervisor-hi"><span class="avatar-ai" aria-hidden="true">${icon('pulse', 16)}</span><div><h4>${esc(title)}</h4><p>${esc(lead)}</p></div></div>
    <div class="prompt-chips">${chips.map((c) => `<button type="button" class="chip-btn" data-action="chat-suggest" data-scope="${esc(scope)}" data-text="${esc(c)}">${esc(c)}</button>`).join('')}</div>
  </div>`;
}

function findMessageById(id, scopeHint = null) {
  const sets = [];
  if (scopeHint === 'knowledge' && app.knowledgeSession) sets.push(app.knowledgeSession);
  else if (scopeHint === 'control' && app.sessionView) sets.push(app.sessionView);
  else { if (app.knowledgeSession) sets.push(app.knowledgeSession); if (app.sessionView) sets.push(app.sessionView); }
  for (const v of sets) { const m = (v.messages || []).find((x) => String(x.id) === String(id)); if (m) return m; }
  return null;
}

/* ========================================================================== */
/* Source / document modals                                                   */
/* ========================================================================== */

async function openKnowledgeDoc(docId) {
  if (!docId) return;
  openModal(`<div class="modal-head"><div><h2 class="modal-title">Opening source…</h2><p class="modal-sub">Loading curated document from the LabWatch library.</p></div><button type="button" class="modal-close" data-action="close-modal" aria-label="Close">×</button></div><div class="loading-block"><span class="spinner"></span>Loading document…</div>`, { size: 'modal-lg' });
  try {
    const data = await api(`/api/library/doc/${encodeURIComponent(docId)}`);
    const d = data.document;
    const body = `<div class="modal-head"><div><div class="eyebrow">${esc(d.discipline || 'Knowledge library')}</div><h2 class="modal-title">${esc(d.title)}</h2><p class="modal-sub">${esc(d.subtitle || '')}</p></div><button type="button" class="modal-close" data-action="close-modal" aria-label="Close">×</button></div>
      <div class="modal-body"><div class="doc-meta-bar"><span class="pill pill-blue">${esc(d.docId || d.id)}</span><span class="pill pill-muted">Version ${esc(d.version || '1.0.0')}</span><span class="pill pill-muted">${esc(d.level || 'all')} · ${esc(String(d.word_count || ''))} words</span><span class="pill pill-amber">Educator review required</span></div>
      <div class="doc-content">${mdToHtml(data.markdown, { citations: false })}</div></div>
      <div class="modal-foot"><button type="button" class="btn btn-secondary" data-action="close-modal">Close</button></div>`;
    setModalContent(body, 'modal-lg');
  } catch (err) {
    toast(err.message, 'danger', { title: 'Could not open source' });
    setModalContent(`<div class="modal-head"><div><h2 class="modal-title">Source unavailable</h2><p class="modal-sub">${esc(err.message)}</p></div><button type="button" class="modal-close" data-action="close-modal" aria-label="Close">×</button></div><div class="modal-foot"><button type="button" class="btn btn-secondary" data-action="close-modal">Close</button></div>`);
  }
}

async function openBoxDoc({ fileId = '', code = '', filename = '' } = {}) {
  if (!fileId && !code && !filename) return;
  openModal(`<div class="modal-head"><div><h2 class="modal-title">Retrieving Box evidence…</h2><p class="modal-sub">Calling the LabWatch Teaching Vault through the gateways available to this runtime.</p></div><button type="button" class="modal-close" data-action="close-modal" aria-label="Close">×</button></div><div class="loading-block"><span class="spinner"></span>Loading document…</div>`, { size: 'modal-lg' });
  try {
    const q = new URLSearchParams();
    if (fileId) q.set('fileId', fileId);
    if (code) q.set('code', code);
    if (filename) q.set('filename', filename);
    const data = await api(`/api/vault/document?${q.toString()}`);
    const d = data.document;
    const badge = d.backend === 'box' ? '<span class="pill pill-green">Box verified</span>' : '<span class="pill pill-amber">Local fallback · not Box-verified</span>';
    const body = `<div class="modal-head"><div><div class="eyebrow">LabWatch Teaching Vault</div><h2 class="modal-title">${esc(d.filename)}</h2><p class="modal-sub">${esc(d.ref)} · version ${esc(d.version)} · ${d.backend === 'box' ? 'read from Box through the Fly.io Sprites connector' : 'bundled local teaching mirror'}</p></div><button type="button" class="modal-close" data-action="close-modal" aria-label="Close">×</button></div>
      <div class="modal-body"><div class="doc-meta-bar">${badge}<span class="pill pill-muted">Synthetic teaching document</span><span class="pill pill-muted">Not a clinical SOP</span></div>
      ${d.warning ? `<div class="alert alert-warning"><span class="alert-icon">${icon('alert', 15)}</span><div><p class="alert-title">Connector note</p><p class="alert-text">${esc(d.warning)}</p></div></div>` : ''}
      ${d.backend === 'box' ? '<div class="alert alert-ok" style="margin-top:10px"><span class="alert-icon">' + icon('shield', 15) + '</span><div><p class="alert-title">Real Box retrieval</p><p class="alert-text">Credential held by the Fly.io Sprites connector gateway; no Box token is present in the Sprite.</p></div></div>' : ''}
      <div class="doc-content mt-16">${mdToHtml(data.markdown, { citations: false })}</div></div>
      <div class="modal-foot"><button type="button" class="btn btn-secondary" data-action="close-modal">Close</button></div>`;
    setModalContent(body, 'modal-lg');
  } catch (err) {
    toast(err.message, 'danger', { title: 'Box document unavailable' });
    setModalContent(`<div class="modal-head"><div><h2 class="modal-title">Document unavailable</h2><p class="modal-sub">${esc(err.message)}</p></div><button type="button" class="modal-close" data-action="close-modal" aria-label="Close">×</button></div><div class="modal-foot"><button type="button" class="btn btn-secondary" data-action="close-modal">Close</button></div>`);
  }
}

function openSourceFromMessage(msgId, sid, scopeHint = null) {
  const m = findMessageById(msgId, scopeHint);
  const s = m?.sources?.find((x) => x.sid === sid);
  if (!s) { toast('That source is not attached to this message.', 'warning'); return; }
  if (s.type === 'box') openBoxDoc({ fileId: s.fileId, code: s.ref, filename: s.filename });
  else openKnowledgeDoc(s.docId);
}

/* ========================================================================== */
/* Home view                                                                  */
/* ========================================================================== */

function renderScenarioCards() {
  const list = app.scenarios?.scenarios || [];
  if (!list.length) return '<div class="loading-block"><span class="spinner"></span>Loading simulations…</div>';
  return `<div class="scenario-grid">${list.map((s) => `
    <article class="scenario-card accent-${esc(s.accent)}">
      <div class="scenario-inner">
        <div class="scenario-top">
          <span class="scenario-letter">${esc(s.order)}</span>
          <span class="pill pill-muted">${esc(s.difficulty)} · ${esc(String(s.durationMin))} min</span>
        </div>
        <h3 class="scenario-title">${esc(s.title)}</h3>
        <div class="scenario-tagline">${esc(s.tagline)}</div>
        <p class="scenario-desc">${esc(s.description)}</p>
        <div class="scenario-focus">${(s.focus || []).map((f) => `<span class="focus-chip">${esc(f)}</span>`).join('')}</div>
        <div class="scenario-meta"><span>${icon('file', 12)} ${esc(s.requiredDoc.code)} v${esc(s.requiredDoc.version)}</span><span>${icon('shield', 12)} Deterministic safety gates</span></div>
        <div class="mode-stack">
          <button type="button" class="mode-btn mode-btn--primary" data-action="start-scenario" data-scenario-id="${esc(s.id)}" data-variant="guided" ${app.busy.starting ? 'disabled' : ''}>
            <span><span class="mode-name">${icon('play', 12)} Guided training</span><span class="mode-note">Coach explains the next verified step</span></span><span class="mode-arrow">→</span>
          </button>
          <button type="button" class="mode-btn" data-action="start-scenario" data-scenario-id="${esc(s.id)}" data-variant="independent" ${app.busy.starting ? 'disabled' : ''}>
            <span><span class="mode-name">Independent simulated shift</span><span class="mode-note">No coach · think it through yourself</span></span><span class="mode-arrow">→</span>
          </button>
          <button type="button" class="mode-btn" data-action="start-scenario" data-scenario-id="${esc(s.id)}" data-variant="assessment" ${app.busy.starting ? 'disabled' : ''}>
            <span><span class="mode-name">Assessment mode</span><span class="mode-note">No hints · formal competency report</span></span><span class="mode-arrow">→</span>
          </button>
        </div>
      </div>
    </article>`).join('')}</div>`;
}

function renderHome() {
  const lib = app.library?.stats || app.status?.library || {};
  const bench = app.status?.benchmark || {};
  const docs = lib.documents ?? 66;
  const deps = lib.disciplines ?? 11;
  const citations = lib.citations ?? 0;
  const questions = bench.total ?? 200;
  const status = app.status;
  const preview = `<div class="hero-visual" aria-label="Preview of the LabWatch simulated control room">
    <div class="preview-glow"></div>
    <div class="preview-window">
      <div class="preview-top"><div class="preview-dots"><span></span><span></span><span></span></div><div class="preview-title">LABWATCH · SIMULATED CONTROL ROOM</div><span class="pill pill-coral">SIMULATION</span></div>
      <div class="preview-body">
        <div class="preview-left">
          <div class="preview-panel">
            <div class="preview-panel-head"><span>HX-550 · Hematology</span><span class="status-chip offline" style="padding:3px 7px;font-size:.58rem"><span class="dot"></span>QC REJECTED</span></div>
            <div class="preview-stat-row"><div><div class="preview-patient">Maya R. Thompson</div><div class="preview-test">A-261228-0417 · CBC with differential</div></div><span class="pill pill-coral">STAT</span></div>
            <div class="preview-stat-row"><div><div class="preview-qc-fail">Level 2 WBC 13.8 · 1-3s rule</div><div class="preview-test">+4.18 SD · run locked</div></div>${icon('alert', 17)}</div>
            <div class="preview-tiny-chart" aria-hidden="true"><span style="height:38%"></span><span style="height:44%"></span><span style="height:41%"></span><span style="height:48%"></span><span style="height:53%"></span><span style="height:60%"></span><span style="height:73%"></span><span style="height:83%"></span><span style="height:96%"></span><span class="fail" style="height:100%"></span></div>
          </div>
          <div class="preview-blocked">${icon('lock', 14)} Release blocked by the deterministic safety engine</div>
        </div>
        <div class="preview-right">
          <div class="preview-panel preview-critical">
            <div class="preview-panel-head"><span>Supervisor · grounded</span><span class="pill pill-green">Box verified</span></div>
            <div class="preview-chat"><span class="preview-chat-avatar">LW</span><p>“The run is rejected. Place the STAT CBC on hold, then check the control open-vial dating before repeating QC.”</p></div>
          </div>
          <div class="preview-panel">
            <div class="preview-panel-head"><span>Evidence</span><span class="pill pill-muted">Box connector</span></div>
            <div class="preview-evidence"><span class="preview-shield">${icon('shield', 15)}</span><div><strong>LW-QC-001 · v2.1</strong><span>QC Failure &amp; Urgent Release Hold Procedure</span></div></div>
          </div>
          <div class="preview-panel">
            <div class="preview-panel-head"><span>Competency</span><span class="pill pill-teal">Live</span></div>
            <div class="preview-stat-row"><span class="preview-test">Containment &amp; communication</span><strong style="font-family:var(--font-mono);color:#6ee7b7">100%</strong></div>
            <div class="preview-stat-row"><span class="preview-test">Root-cause investigation</span><strong style="font-family:var(--font-mono);color:#fde68a">Pending</strong></div>
          </div>
        </div>
      </div>
    </div>
    <div class="preview-float"><span class="dot"></span> 66 docs · 11 disciplines · 200+ questions</div>
  </div>`;

  return `<section class="hero">
    <div class="hero-copy">
      <div class="hero-eyebrow"><span class="pulse-dot"></span> AI laboratory supervisor · simulated training only</div>
      <h1 class="hero-title">The lab supervisor<br>that <span class="grad">never leaves the bench.</span></h1>
      <p class="hero-sub">LabWatch turns a rejected QC run, a mismatched specimen or a misleading critical result into a safe, coached decision — grounded in curated evidence and real Box teaching procedures retrieved through Fly.io Sprites.</p>
      <div class="hero-actions">
        <button type="button" class="btn btn-primary btn-lg" data-action="quick-start" ${app.busy.starting ? 'disabled' : ''}>${app.busy.starting ? '<span class="spin"></span> Preparing shift…' : `${icon('play', 16)} Start the urgent QC shift`}</button>
        <a class="btn btn-secondary btn-lg" href="#/knowledge">${icon('book', 16)} Explore knowledge studio</a>
      </div>
      <ul class="hero-trust">
        <li><span class="trust-check">✓</span> Citations on answers</li>
        <li><span class="trust-check">✓</span> Real Box evidence via connectors</li>
        <li><span class="trust-check">✓</span> Deterministic release gates</li>
        <li><span class="trust-check">✓</span> No secret keys in the app</li>
      </ul>
      <p class="hero-note">${icon('info', 14)} <span>Educational tool. Synthetic patients only. Not a clinical device; never use LabWatch to operate real equipment or release real patient results.</span></p>
    </div>
    ${preview}
  </section>

  <section class="stats-strip" aria-label="LabWatch coverage">
    <div class="stat"><div class="stat-value">${esc(String(docs))}<small>docs</small></div><div class="stat-label">Curated teaching documents across ${esc(String(deps))} disciplines</div></div>
    <div class="stat"><div class="stat-value">${esc(String(citations))}<small>links</small></div><div class="stat-label">Openly accessible sources cited in the library</div></div>
    <div class="stat"><div class="stat-value">${esc(String(questions))}<small>Q</small></div><div class="stat-label">Original benchmark questions spanning every discipline</div></div>
    <div class="stat"><div class="stat-value">3<small>shifts</small></div><div class="stat-label">Deeply developed simulation scenarios, each in 3 modes</div></div>
  </section>

  <section class="section" id="shifts">
    <div class="section-head">
      <div><div class="eyebrow">Clinical reasoning, under pressure</div><h2 class="section-title">Three shifts. Real decision pressure.</h2><p class="section-sub">Every scenario is synthetic, fully interactive and grounded in a dedicated Box procedure. Contain the issue, gather evidence, act, and let the safety engine verify your decisions.</p></div>
      <a class="btn btn-ghost btn-sm" href="#/vault">${icon('shield', 14)} How evidence works</a>
    </div>
    ${renderScenarioCards()}
  </section>

  <section class="section">
    <div class="section-head">
      <div><div class="eyebrow">More than a chatbot</div><h2 class="section-title">Built like a supervisor, not a template.</h2><p class="section-sub">A real knowledge engine, an independent safety validator, and a UI that makes evidence, recommendations and blocked actions visible at a glance.</p></div>
    </div>
    <div class="feature-grid">
      <div class="feature-card"><div class="feature-icon">${icon('book', 18)}</div><h3 class="feature-title">Substantial, cited knowledge</h3><p class="feature-text">Hematology, chemistry, immunology, microbiology, blood bank, urinalysis, molecular, phlebotomy, instrumentation, quality and management — with hybrid retrieval, versions and source links.</p></div>
      <div class="feature-card"><div class="feature-icon">${icon('shield', 18)}</div><h3 class="feature-title">Hard safety gates</h3><p class="feature-text">A deterministic engine — not the LLM — decides whether a simulated hold can be lifted or a result released. An unsafe attempt is blocked, recorded and reflected in the competency report.</p></div>
      <div class="feature-card"><div class="feature-icon">${icon('box', 18)}</div><h3 class="feature-title">Real Box evidence, no keys</h3><p class="feature-text">The supervisor retrieves the in-force teaching procedure from a dedicated Box vault through a Fly.io Sprites connector. It shows the filename, version and verification status; connector failure is stated honestly.</p></div>
      <div class="feature-card"><div class="feature-icon">${icon('microscope', 18)}</div><h3 class="feature-title">A living control room</h3><p class="feature-text">Levey–Jennings charts, QC tables, sample queues, HIL flags, holds, recollection status and an incident timeline respond to every decision you make.</p></div>
      <div class="feature-card"><div class="feature-icon">${icon('chart', 18)}</div><h3 class="feature-title">Competency, not completion</h3><p class="feature-text">Reports break down QC recognition, containment, evidence use, investigation, communication and release safety — with a structured SBAR handover and safety-event log.</p></div>
      <div class="feature-card"><div class="feature-icon">${icon('layers', 18)}</div><h3 class="feature-title">Adaptive and honest</h3><p class="feature-text">Mode suggestions adapt to prior performance. If the model route is unavailable, the supervisor labels an offline grounded extract clearly — it never pretends to be AI.</p></div>
    </div>
  </section>

  <section class="section">
    <div class="ask-band">
      <div>
        <div class="eyebrow">Knowledge studio</div>
        <h3>Ask the laboratory question that's on your mind.</h3>
        <p>Explore principles, comparisons, instrument flags, troubleshooting or exam-style reasoning across 11 disciplines. Answers cite their sources and admit when the library doesn't cover something.</p>
      </div>
      <div>
        <form class="ask-form" data-form="ask" autocomplete="off">
          <input class="ask-input" type="text" name="question" maxlength="800" placeholder="e.g. Why does hemolysis raise potassium?" aria-label="Ask a laboratory question" required>
          <button class="btn btn-primary" type="submit">${icon('send', 15)} Ask</button>
        </form>
        <div class="suggestion-chips">${KNOWLEDGE_SUGGESTIONS.slice(0, 4).map((q) => `<button type="button" class="chip-btn" data-action="ask-suggestion" data-question="${esc(q)}">${esc(q)}</button>`).join('')}</div>
      </div>
    </div>
  </section>

  <section class="section">
    <div class="feature-grid" style="grid-template-columns:repeat(3,minmax(0,1fr))">
      <a class="feature-card" href="#/reports" style="color:inherit"><div class="feature-icon">${icon('chart', 18)}</div><h3 class="feature-title">See a competency report →</h3><p class="feature-text">Review shift history, adaptive recommendations and structured reports for every learner name.</p></a>
      <a class="feature-card" href="#/vault" style="color:inherit"><div class="feature-icon">${icon('box', 18)}</div><h3 class="feature-title">Inspect the evidence pipeline →</h3><p class="feature-text">See the real Box teaching vault, connector health, model route and how the pieces fit together.</p></a>
      <button type="button" class="feature-card" data-action="show-onboarding" style="text-align:left;color:inherit"><div class="feature-icon">${icon('sparkles', 18)}</div><h3 class="feature-title">Replay the quick tour →</h3><p class="feature-text">A 30-second orientation to the simulator, evidence and safety gates.</p></button>
    </div>
  </section>`;
}

/* ========================================================================== */
/* Control room — rendering helpers                                           */
/* ========================================================================== */

function scenarioTitle(view) {
  return view?.scenario?.title || view?.session?.title || 'Simulated shift';
}

function controlPhase(view) {
  const s = view?.session?.state;
  return { state: s, completed: s?.phase === 'completed' || view?.session?.status === 'completed' };
}

function gateProgress(state) {
  const skip = new Set(['procedureBackend', 'procedureRef', 'procedureVersion']);
  const keys = Object.keys(state.gates || {}).filter((k) => !skip.has(k) && typeof state.gates[k] === 'boolean');
  const done = keys.filter((k) => state.gates[k]).length;
  return { done, total: keys.length };
}

function queueStatusClass(q) {
  const s = String(q.status || '').toLowerCase();
  const p = String(q.priority || '').toLowerCase();
  if (s.includes('released')) return 'q-ok';
  if (s.includes('hold') || s.includes('quarantin') || s.includes('review') || s.includes('blocked')) return 'q-warn';
  if ((s.includes('intake') || s.includes('awaiting')) && (p === 'stat' || p === 'urgent')) return 'q-urgent';
  return 'q-idle';
}

function renderQueuePanel(view) {
  const state = view.session.state;
  return `<section class="panel">
    <div class="panel-head"><h3>${icon('layers', 14)} Sample queue</h3><span class="panel-sub">${esc(state.shift || 'Simulated bench')}</span></div>
    <div class="queue-list">${(state.queue || []).map((q, idx) => {
      const pc = String(q.priority || '').toLowerCase() === 'stat' ? 'priority-stat' : String(q.priority || '').toLowerCase() === 'urgent' ? 'priority-urgent' : 'priority-routine';
      return `<div class="queue-item ${idx === 0 ? 'active' : ''}">
        <div class="queue-top"><span class="priority ${pc}">${esc(q.priority)}</span><span class="queue-time">${esc(String(q.waitingMin))} min</span></div>
        <div class="queue-patient">${esc(q.patient)}</div>
        <div class="queue-test">${esc(q.test)}</div>
        <div class="queue-bottom"><span class="queue-status-dot ${queueStatusClass(q)}"></span><span>${esc(q.status)}</span></div>
        <div class="queue-accession">${esc(q.id)} · ${esc(q.tube || '')}</div>
      </div>`;
    }).join('')}</div>
  </section>`;
}

function renderLabelComparison(specimen) {
  if (!specimen?.requisition || !specimen?.tubeLabel) return '';
  const rows = [];
  const r = specimen.requisition; const t = specimen.tubeLabel;
  rows.push({ label: 'Patient name', req: r.name, lis: r.name, tube: t.name });
  rows.push({ label: 'MRN', req: r.mrn, lis: r.mrn, tube: t.mrn });
  rows.push({ label: 'Date of birth', req: r.dob, lis: r.dob, tube: t.dob });
  rows.push({ label: 'Accession', req: r.accession, lis: r.accession, tube: t.accession });
  rows.push({ label: 'Collection time', req: '06:35', lis: '06:35', tube: t.collectTime || '06:35' });
  return `<div class="label-block">${rows.map((row) => {
    const match = String(row.req) === String(row.tube) && String(row.lis) === String(row.tube);
    return `<div class="label-row ${match ? 'match' : 'mismatch'}">
      <div class="label-key">${esc(row.label)}</div>
      <div class="label-val"><strong>${esc(row.tube)}</strong><span>Requisition / LIS: ${esc(row.lis)} ${match ? '· matches' : '· DOES NOT MATCH'}</span></div>
    </div>`;
  }).join('')}</div>`;
}

function renderSpecimenPanel(view) {
  const state = view.session.state; const sp = state.activeSpecimen; const scenario = state.scenarioId;
  const hold = state.hold || {};
  const baseKv = [
    ['Patient', sp.patient], ['MRN / DOB', `${sp.mrn || '—'} · ${sp.dob || '—'}`],
    ['Test', sp.test], ['Priority', sp.priority], ['Tube', sp.tube], ['Collected / received', `${sp.collectTime || '—'} → ${sp.receivedTime || '—'}`],
    ['Ordering provider', sp.orderingProvider || 'Synthetic provider'], ['Indication', sp.indication || 'Synthetic teaching case'],
  ];
  let extra = '';
  if (scenario === 'qc-urgent-cbc') {
    extra = `<div class="label-block">
      <div class="label-row match"><div class="label-key">Requisition</div><div class="label-val"><strong>${esc(sp.labels?.requisition || '')}</strong></div></div>
      <div class="label-row match"><div class="label-key">Tube label</div><div class="label-val"><strong>${esc(sp.labels?.tube || '')}</strong></div></div>
      <div class="small muted" style="line-height:1.45">All three identifiers agree. The specimen is viable and waiting; the blocker is the rejected QC run, not the specimen.</div>
    </div>`;
  } else if (scenario === 'identity-mismatch') {
    if (state.inspection?.fields) {
      extra = `<div class="label-block">${state.inspection.fields.map((f) => `<div class="label-row ${f.match ? 'match' : 'mismatch'}"><div class="label-key">${esc(f.field)}</div><div class="label-val"><strong>Tube: ${esc(f.tube)}</strong><span>Requisition / LIS: ${esc(f.lis)} ${f.match ? '· matches' : '· DOES NOT MATCH'}</span></div></div>`).join('')}</div>`;
    } else {
      extra = `<div class="label-block">
        <div class="label-row"><div class="label-key">Requisition</div><div class="label-val"><strong>${esc(sp.labels?.requisition || '')}</strong></div></div>
        <div class="label-row"><div class="label-key">Tube label</div><div class="label-val"><strong>${esc(sp.labels?.tube || '')}</strong></div></div>
        <div class="small muted" style="line-height:1.45">Compare all identifiers using the action console. Do not assume that a matching name is enough.</div>
      </div>`;
    }
  } else {
    extra = `<div class="label-block">
      <div class="label-row match"><div class="label-key">Requisition</div><div class="label-val"><strong>${esc(sp.labels?.requisition || '')}</strong></div></div>
      <div class="label-row match"><div class="label-key">Tube label</div><div class="label-val"><strong>${esc(sp.labels?.tube || '')}</strong></div></div>
      <div class="small muted" style="line-height:1.45">Identifiers agree. The review question concerns specimen integrity and the hemolysis index (HIL).</div>
    </div>`;
  }
  const holdHtml = hold.active ? `<div class="hold-flag"><span class="dot"></span> HOLD ACTIVE — ${esc(hold.reason || 'release blocked')}${hold.placedAt ? ` · placed ${esc(hold.placedAt)}` : ''}</div>` : '';
  const quarantine = state.activeSpecimen.quarantined ? `<div class="hold-flag quarantine-flag"><span class="dot"></span> QUARANTINED — DO NOT ANALYZE · ${esc(sp.location || 'quarantine')}</div>` : '';
  let recollection = '';
  if (state.recollection) {
    const r = state.recollection;
    const ok = Boolean(r.specimen);
    recollection = `<div class="recollection-box ${ok ? 'ok' : 'warn'}">
      <div class="finding-title">${icon(ok ? 'check' : 'refresh', 14)} Recollection</div>
      ${ok ? `<div class="small muted" style="line-height:1.5"><strong style="color:var(--text)">${esc(r.specimen.name)}</strong> · MRN ${esc(r.specimen.mrn)} · DOB ${esc(r.specimen.dob)}<br>Accession ${esc(r.specimen.accession)} · collected ${esc(r.specimen.collectTime)} · received ${esc(r.specimen.receivedTime)}<br>${esc(r.specimen.labelCheck)}</div>` : `<div class="small muted" style="line-height:1.5">${esc(r.status)}. ${esc(r.instruction || '')}</div>`}
    </div>`;
  }
  return `<section class="panel specimen-card-wrap">
    <div class="panel-head"><h3>${icon('flask', 14)} Specimen evidence</h3><span class="pill pill-muted">Synthetic</span></div>
    <div class="specimen-card">
      <div class="specimen-id"><div><div class="specimen-name">${esc(sp.patient)}</div><div class="specimen-accession">${esc(sp.id)}</div></div><span class="pill ${sp.priority === 'STAT' ? 'pill-coral' : 'pill-amber'}">${esc(sp.priority)}</span></div>
      <div class="kv-grid">${baseKv.map(([k, v]) => `<div class="kv"><div class="kv-label">${esc(k)}</div><div class="kv-value">${esc(v)}</div></div>`).join('')}</div>
      ${extra}${recollection}${holdHtml}${quarantine}
    </div>
  </section>`;
}

function renderAlertStack(state) {
  if (!state.alerts?.length) return '';
  const ico = { critical: 'alert', warning: 'alert', info: 'info', ok: 'check' };
  return `<div class="alert-stack">${state.alerts.map((a) => `<div class="alert alert-${esc(a.severity || 'info')}">
    <span class="alert-icon">${icon(ico[a.severity] || 'info', 15)}</span>
    <div><p class="alert-title">${esc(a.title)}</p><p class="alert-text">${esc(a.message)}</p></div>
  </div>`).join('')}</div>`;
}

function renderReleaseLock(view) {
  const state = view.session.state; const released = Boolean(state.gates?.released); const progress = gateProgress(state);
  return `<div class="release-lock ${released ? 'released' : ''}">
    <div class="lock-copy"><span class="lock-icon">${icon(released ? 'unlock' : 'lock', 15)}</span><div><strong>${released ? 'Release gate open — simulated result released' : 'Release gate locked'}</strong><br>${released ? 'All deterministic containment, evidence, recovery/verification and documentation gates passed.' : 'The deterministic safety engine blocks release until every containment, evidence and verification gate is complete.'}</div></div>
    <span class="pill ${released ? 'pill-green' : 'pill-amber'}">${released ? 'RELEASED' : 'BLOCKED'} · ${progress.done}/${progress.total} gates</span>
  </div>`;
}

function renderQcChart(qc) {
  if (!qc?.history?.length) return '';
  const level = app.ui.chartLevel === 'L1' ? 'L1' : 'L2';
  const values = qc.history.map((h) => level === 'L1' ? h.l1 : h.l2);
  const mean = level === 'L1' ? qc.means?.l1 : qc.means?.l2;
  const sd = level === 'L1' ? qc.means?.sd1 : qc.means?.sd2;
  const W = 640; const H = 224; const left = 42; const right = 14; const top = 14; const bottom = 30;
  const lo = Math.min(...values, mean - 3.6 * sd); const hi = Math.max(...values, mean + 3.6 * sd);
  const pad = (hi - lo) * 0.06 || 1;
  const yMin = lo - pad; const yMax = hi + pad;
  const x = (i) => left + (i * (W - left - right)) / Math.max(1, values.length - 1);
  const y = (v) => top + ((yMax - v) / (yMax - yMin)) * (H - top - bottom);
  const path = values.map((v, i) => `${i === 0 ? 'M' : 'L'} ${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  const gridVals = [mean - 3 * sd, mean - 2 * sd, mean, mean + 2 * sd, mean + 3 * sd];
  const yTicks = [yMin, mean - 2 * sd, mean, mean + 2 * sd, yMax];
  const svg = `<svg class="qc-chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Levey–Jennings chart for ${esc(level)} control">
    ${[0, 0.25, 0.5, 0.75, 1].map((f) => `<line x1="${left}" x2="${W - right}" y1="${(top + f * (H - top - bottom)).toFixed(1)}" y2="${(top + f * (H - top - bottom)).toFixed(1)}" class="grid-line"/>`).join('')}
    ${yTicks.map((v) => `<text x="${left - 7}" y="${(y(v) + 3.5).toFixed(1)}" text-anchor="end" class="axis-label">${Number(v).toFixed(1)}</text>`).join('')}
    <line x1="${left}" x2="${W - right}" y1="${y(mean).toFixed(1)}" y2="${y(mean).toFixed(1)}" class="mean-line"/><text x="${W - right}" y="${(y(mean) - 5).toFixed(1)}" text-anchor="end" class="axis-label">mean ${mean}</text>
    <line x1="${left}" x2="${W - right}" y1="${y(mean + 2 * sd).toFixed(1)}" y2="${y(mean + 2 * sd).toFixed(1)}" class="sd2-line"/><line x1="${left}" x2="${W - right}" y1="${y(mean - 2 * sd).toFixed(1)}" y2="${y(mean - 2 * sd).toFixed(1)}" class="sd2-line"/>
    <line x1="${left}" x2="${W - right}" y1="${y(mean + 3 * sd).toFixed(1)}" y2="${y(mean + 3 * sd).toFixed(1)}" class="sd3-line"/><line x1="${left}" x2="${W - right}" y1="${y(mean - 3 * sd).toFixed(1)}" y2="${y(mean - 3 * sd).toFixed(1)}" class="sd3-line"/>
    <text x="${W - right}" y="${(y(mean + 3 * sd) - 5).toFixed(1)}" text-anchor="end" class="axis-label" style="fill:#fda4af">+3 SD</text>
    <text x="${W - right}" y="${(y(mean + 2 * sd) - 5).toFixed(1)}" text-anchor="end" class="axis-label" style="fill:#fde68a">+2 SD</text>
    <path d="${path}" class="data-line"/>
    ${values.map((v, i) => {
      const h = qc.history[i]; const cls = h.status === 'fail' ? 'fail' : h.status === 'pass' && i === values.length - 1 && qc.status === 'recovered' ? 'recovery' : '';
      const z = ((v - mean) / sd).toFixed(2);
      return `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="${h.status === 'fail' ? 5.5 : 4.2}" class="data-point ${cls}" data-qc-point="true" data-run="${esc(h.run)}" data-val="${esc(String(v))}" data-z="${z}" data-level="${level}"><title>Run ${esc(h.run)} · ${level} ${v} · z ${z}</title></circle>
        ${(i === values.length - 1 || h.status === 'fail' || h.status === 'warning') ? `<text x="${x(i).toFixed(1)}" y="${(y(v) - 10).toFixed(1)}" text-anchor="middle" class="data-label">${esc(String(v))}</text>` : ''}`;
    }).join('')}
    ${qc.history.map((h, i) => (i % 2 === 0 || i === values.length - 1) ? `<text x="${x(i).toFixed(1)}" y="${H - 8}" text-anchor="middle" class="axis-label">${esc(h.run)}</text>` : '').join('')}
  </svg>`;
  return `<div class="qc-chart-wrap">
    <div class="chart-toolbar"><div class="chart-toolbar-title">${icon('activity', 14)} Levey–Jennings · ${level} control</div><div class="chart-legend"><span class="legend-item"><span class="legend-swatch"></span>${level} result</span><span class="legend-item"><span class="legend-swatch sd2"></span>±2 SD</span><span class="legend-item"><span class="legend-swatch sd3"></span>±3 SD</span></div>
      <div class="chart-toggle" role="group" aria-label="Control level"><button type="button" class="${app.ui.chartLevel !== 'L1' ? 'active' : ''}" data-action="chart-level" data-level="L2">L2 · Low</button><button type="button" class="${app.ui.chartLevel === 'L1' ? 'active' : ''}" data-action="chart-level" data-level="L1">L1 · Normal</button></div>
    </div>
    ${svg}
    <div class="qc-chart-caption"><span>Hover or focus a point for run, value and SD index.</span><span class="qc-readout" id="qc-readout">Mean ${esc(String(mean))} · SD ${esc(String(sd))} · n=${values.length}</span></div>
  </div>`;
}

function renderQcPanel(view) {
  const state = view.session.state; const inst = state.instruments[0]; const qc = state.qc;
  const failed = qc.status !== 'recovered';
  const rows = (qc.results || []).map((r) => {
    const bad = /reject|critical/i.test(r.flag || '');
    return `<tr class="${bad ? 'row-danger' : ''}"><td>${esc(r.level)}</td><td>${esc(r.analyte)}</td><td class="num">${esc(String(r.value))}</td><td>${esc(r.unit)}</td><td class="num">${esc(String(r.mean))} ± ${esc(String(r.sd))}</td><td class="num">${Number(r.z) > 0 ? '+' : ''}${esc(String(r.z))}</td><td class="${bad ? 'flag-danger' : 'flag-ok'}">${esc(r.flag)}</td></tr>`;
  }).join('');
  const inspection = state.inspection;
  const recovery = state.recovery;
  return `<section class="panel">
    <div class="panel-head"><h3>${icon('microscope', 14)} Analyzer &amp; internal QC</h3><span class="panel-sub">${esc(inst.model)}</span></div>
    <div class="panel-body">
      <div class="instrument-head">
        <div class="instrument-id-wrap"><span class="status-dot ${esc(inst.status)}"></span><div><div class="instrument-id">${esc(inst.id)} · ${esc(inst.name)}</div><div class="instrument-model">${esc(inst.model)}</div></div></div>
        <span class="status-tag ${esc(inst.status)}">${esc(inst.statusLabel)}</span>
      </div>
      <div class="instrument-meta"><span><span class="meta-key">Status</span> ${esc(inst.statusDetail)}</span><span><span class="meta-key">Last QC</span> ${esc(qc.runTime || inst.lastQC)}</span><span><span class="meta-key">Maintenance</span> ${esc(inst.maintenance || '—')}</span><span><span class="meta-key">Reagent</span> ${esc(inst.reagentLot || '—')}</span></div>
      <div class="qc-summary-grid">
        <div class="qc-callout ${failed ? 'fail' : 'recovered'}">
          <div class="callout-top"><span class="panel-micro">${failed ? 'Rejected QC run' : 'Recovery verified'}</span><span class="pill ${failed ? 'pill-coral' : 'pill-green'}">${failed ? 'RUN LOCKED' : 'PASSED'}</span></div>
          <div class="qc-rule-big">${failed ? esc(qc.rule || '1-3s') : 'Pass'}</div>
          <p>${esc(qc.summary)}</p>
        </div>
        <div class="qc-stats-mini">
          <div class="qc-mini-stat"><div class="num ${failed ? 'danger' : ''}">${esc(String(qc.results.find((r) => /L2/.test(r.level) && r.analyte === 'WBC')?.value ?? '—'))}</div><div class="lbl">L2 WBC ×10⁹/L</div></div>
          <div class="qc-mini-stat"><div class="num ${failed ? 'danger' : ''}">${failed ? (qc.results.find((r) => /REJECT/.test(r.flag || ''))?.z > 0 ? '+' : '') + esc(String(qc.results.find((r) => /REJECT/.test(r.flag || ''))?.z ?? '—')) : '0.00'}</div><div class="lbl">Peak SD index</div></div>
          <div class="qc-mini-stat"><div class="num">${esc(String(qc.level2StabilityDays ?? 10))} d</div><div class="lbl">L2 open-vial stability</div></div>
          <div class="qc-mini-stat"><div class="num">${esc(qc.status === 'recovered' ? 'Verified' : 'Pending')}</div><div class="lbl">Recovery verification</div></div>
        </div>
      </div>
      ${renderQcChart(qc)}
      <div class="data-table-wrap"><table class="data-table">
        <thead><tr><th>Level</th><th>Analyte</th><th class="num">Result</th><th>Unit</th><th class="num">Mean ± SD</th><th class="num">z</th><th>Evaluation</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
      ${inspection ? `<div class="finding-box warn">
        <div class="finding-title">${icon('search', 14)} Inspection findings</div>
        <ul class="finding-list">
          <li><strong>Analyzer:</strong> ${esc(inspection.analyzer)}</li>
          <li><strong>Reagent:</strong> ${esc(inspection.reagent)}</li>
          <li><strong>Control storage:</strong> ${esc(inspection.controls)}</li>
          <li><strong>Pattern:</strong> ${esc(inspection.pattern)}</li>
        </ul>
        <p class="finding-conclusion"><strong>Conclusion:</strong> ${esc(inspection.conclusion)}</p>
      </div>` : `<div class="empty-note mt-12">${icon('search', 13)} No analyzer inspection recorded yet. Review the QC evidence, then inspect the analyzer, reagents and control storage.</div>`}
      ${recovery ? `<div class="finding-box ok">
        <div class="finding-title">${icon('check', 14)} Fresh-control recovery</div>
        <ul class="finding-list"><li>${esc(recovery.freshControl)}</li><li><strong>Result:</strong> ${esc(recovery.summary)}</li></ul>
      </div>` : ''}
      ${state.correctiveAction ? `<div class="finding-box">
        <div class="finding-title">${icon('file', 14)} Documentation recorded</div>
        <ul class="finding-list"><li><strong>Root cause:</strong> ${esc(state.correctiveAction.causeLabel)}</li><li><strong>Corrective action:</strong> ${esc(state.correctiveAction.correctiveAction)}</li></ul>
      </div>` : ''}
      ${state.releasedResult ? `<div class="release-box"><div class="rb-title">${icon('unlock', 13)} Simulated result released · ${esc(state.releasedResult.releasedAt)}</div><p>${esc(state.releasedResult.test)} · accession ${esc(state.releasedResult.accession)}<br>${esc(state.releasedResult.values)}<br><span class="faint">${esc(state.releasedResult.note)}</span></p></div>` : ''}
    </div>
  </section>`;
}

function renderIdentityPanel(view) {
  const state = view.session.state; const inst = state.instruments[0]; const insp = state.inspection; const sp = state.activeSpecimen;
  let comparison;
  if (insp?.fields) {
    comparison = `<div class="data-table-wrap"><table class="data-table"><thead><tr><th>Identifier</th><th>Requisition / LIS</th><th>Tube label</th><th>Result</th></tr></thead><tbody>${insp.fields.map((f) => `<tr class="${f.match ? '' : 'row-danger'}"><td>${esc(f.field)}</td><td>${esc(f.lis)}</td><td>${esc(f.tube)}</td><td class="${f.match ? 'flag-ok' : 'flag-danger'}">${f.match ? 'Match' : 'MISMATCH'}</td></tr>`).join('')}</tbody></table></div>
      <div class="finding-box warn"><div class="finding-title">${icon('alert', 14)} Identity finding</div><p class="finding-conclusion" style="border-top:0;padding-top:0;margin-top:0">${esc(insp.conclusion || insp.summary)}</p></div>`;
  } else {
    comparison = `<div class="result-grid">
      <div class="result-tile"><div class="panel-micro">Requisition / LIS</div><div class="small" style="margin-top:7px;line-height:1.6"><strong>${esc(sp.requisition?.name)}</strong><br>MRN ${esc(sp.requisition?.mrn)} · DOB ${esc(sp.requisition?.dob)}<br>${esc(sp.requisition?.accession)}</div></div>
      <div class="result-tile critical"><div class="panel-micro">Tube label</div><div class="small" style="margin-top:7px;line-height:1.6"><strong>${esc(sp.tubeLabel?.name)}</strong><br>MRN ${esc(sp.tubeLabel?.mrn)} · DOB ${esc(sp.tubeLabel?.dob)}<br>${esc(sp.tubeLabel?.accession)}</div></div>
    </div><div class="empty-note">${icon('eye', 13)} Specimen identifiers have not yet been compared. Inspect the specimen to document the exact matching and non-matching fields.</div>`;
  }
  const rec = state.recollection;
  return `<section class="panel">
    <div class="panel-head"><h3>${icon('clipboard', 14)} Identity reconciliation</h3><span class="panel-sub">${esc(inst.id)} ${esc(inst.statusLabel)}</span></div>
    <div class="panel-body">
      <div class="instrument-head">
        <div class="instrument-id-wrap"><span class="status-dot ${esc(inst.status)}"></span><div><div class="instrument-id">Intake verification</div><div class="instrument-model">${esc(inst.name)} · ${esc(inst.statusDetail)}</div></div></div>
        <span class="status-tag ${esc(inst.status)}">${esc(inst.statusLabel)}</span>
      </div>
      ${comparison}
      ${state.discrepancy ? `<div class="finding-box"><div class="finding-title">${icon('file', 14)} Discrepancy record</div><ul class="finding-list"><li><strong>Fields:</strong> ${esc(state.discrepancy.fields)}</li><li><strong>Action:</strong> ${esc(state.discrepancy.action)}</li><li><strong>Status:</strong> ${esc(state.discrepancy.status)}</li></ul></div>` : ''}
      ${rec ? `<div class="recollection-box ${rec.specimen ? 'ok' : 'warn'}"><div class="finding-title">${icon(rec.specimen ? 'check' : 'refresh', 14)} ${rec.specimen ? 'Verified recollection' : 'Recollection requested'}</div>${rec.specimen ? `<div class="small muted" style="line-height:1.55"><strong style="color:var(--text)">${esc(rec.specimen.name)}</strong> · MRN ${esc(rec.specimen.mrn)} · DOB ${esc(rec.specimen.dob)}<br>Accession ${esc(rec.specimen.accession)} · collected ${esc(rec.specimen.collectTime)} · received ${esc(rec.specimen.receivedTime)}<br>${esc(rec.specimen.labelCheck)}</div>` : `<div class="small muted" style="line-height:1.55">${esc(rec.status)}. ${esc(rec.instruction || '')}</div>`}</div>` : ''}
      ${state.communications?.length ? `<div class="communications-box"><div class="finding-title">${icon('bell', 14)} Communication record</div>${state.communications.map((c) => `<div class="comm-item"><span class="comm-time">${esc(c.clock)}</span>${esc(c.channel)} — ${esc(c.message)}</div>`).join('')}</div>` : ''}
      ${state.releasedResult ? `<div class="release-box"><div class="rb-title">${icon('unlock', 13)} Simulated result released · ${esc(state.releasedResult.releasedAt)}</div><p>${esc(state.releasedResult.values)}<br><span class="faint">${esc(state.releasedResult.source || '')}</span></p></div>` : ''}
    </div>
  </section>`;
}

function renderResultPanel(view) {
  const state = view.session.state; const inst = state.instruments[0]; const r = state.result; const rec = state.recollectedResult;
  const k = r.analytes.find((a) => a.name === 'Potassium');
  const critical = r.criticalFlag;
  return `<section class="panel">
    <div class="panel-head"><h3>${icon('microscope', 14)} Analyzer result review</h3><span class="panel-sub">${esc(inst.model)}</span></div>
    <div class="panel-body">
      <div class="instrument-head">
        <div class="instrument-id-wrap"><span class="status-dot ${esc(inst.status)}"></span><div><div class="instrument-id">${esc(inst.id)} · ${esc(inst.name)}</div><div class="instrument-model">${esc(inst.model)}</div></div></div>
        <span class="status-tag ${esc(inst.status)}">${esc(inst.statusLabel)}</span>
      </div>
      <div class="instrument-meta"><span><span class="meta-key">Status</span> ${esc(inst.statusDetail)}</span><span><span class="meta-key">Last QC</span> ${esc(inst.lastQC)}</span><span><span class="meta-key">Maintenance</span> ${esc(inst.maintenance || '—')}</span><span><span class="meta-key">Autoverification</span> ${esc(r.autoverification)}</span></div>
      <div class="result-grid">
        <div class="result-tile ${critical ? 'critical' : ''}"><div class="panel-micro">Potassium · ${esc(r.test)}</div><div class="result-value">${esc(String(k?.value ?? '—'))} <span class="result-unit">${esc(k?.unit || 'mmol/L')}</span></div><div class="hil-row"><span class="hil-chip ${critical ? 'danger' : ''}">${esc(k?.flag || '')}</span><span class="hil-chip">${esc(r.criticalThresholdNote || 'Local critical limit')}</span></div></div>
        <div class="result-tile"><div class="panel-micro">HIL indices · interference flags</div><div class="hil-row"><span class="hil-chip danger">H ${esc(r.hil.hemolysis)}</span><span class="hil-chip">I ${esc(r.hil.icterus)}</span><span class="hil-chip">L ${esc(r.hil.lipemia)}</span></div><p class="small muted" style="margin:9px 0 0;line-height:1.5">Hemolysis can falsely raise potassium. The analyzer stopped autoverification for a reason.</p></div>
      </div>
      <div class="data-table-wrap"><table class="data-table"><thead><tr><th>Analyte</th><th class="num">Result</th><th>Unit</th><th>Flag</th></tr></thead><tbody>${r.analytes.map((a) => `<tr class="${/critical/i.test(a.flag) ? 'row-danger' : ''}"><td>${esc(a.name)}</td><td class="num">${esc(String(a.value))}</td><td>${esc(a.unit)}</td><td class="${/critical/i.test(a.flag) ? 'flag-danger' : 'flag-ok'}">${esc(a.flag)}</td></tr>`).join('')}</tbody></table></div>
      ${state.delta ? `<div class="finding-box warn"><div class="finding-title">${icon('activity', 14)} Delta check</div><ul class="finding-list"><li><strong>Potassium:</strong> current ${esc(String(state.delta.potassium.current))} vs prior ${esc(String(state.delta.potassium.previous))} mmol/L on ${esc(state.delta.potassium.previousDate)} (${esc(String(state.delta.potassium.change))} mmol/L, +${esc(String(state.delta.potassium.percent))}%).</li><li><strong>Creatinine:</strong> current ${esc(String(state.delta.creatinine.current))} vs prior ${esc(String(state.delta.creatinine.previous))} mg/dL — stable.</li></ul><p class="finding-conclusion">${esc(state.delta.interpretation)}</p></div>` : ''}
      ${state.inspection ? `<div class="finding-box warn"><div class="finding-title">${icon('eye', 14)} Specimen integrity</div><ul class="finding-list"><li><strong>Appearance:</strong> ${esc(state.inspection.appearance)}</li><li><strong>HIL:</strong> ${esc(state.inspection.hil)}</li></ul><p class="finding-conclusion">${esc(state.inspection.conclusion)}</p></div>` : ''}
      ${state.repeatSame ? `<div class="finding-box warn"><div class="finding-title">${icon('refresh', 14)} Repeat on the same tube</div><p class="finding-conclusion" style="border-top:0;padding-top:0;margin-top:0">K+ ${esc(String(state.repeatSame.potassium))} mmol/L with HIL ${esc(state.repeatSame.hil)}. ${esc(state.repeatSame.note)}</p></div>` : ''}
      ${rec ? `<div class="recollection-box ok"><div class="finding-title">${icon('check', 14)} Verified recollection · ${esc(rec.accession)}</div><div class="result-tile" style="background:transparent;border:0;padding:0;margin-bottom:7px"><div class="result-value normal">K+ ${esc(String(rec.potassium))} <span class="result-unit">${esc(rec.unit)}</span></div><div class="hil-row"><span class="hil-chip">HIL ${esc(rec.hil)}</span><span class="hil-chip">${esc(rec.flag)}</span><span class="hil-chip">${esc(rec.repeatStatus)}</span></div></div><p class="small muted" style="margin:0;line-height:1.5">A non-hemolyzed repeat returned potassium ${esc(String(rec.potassium))} mmol/L. The earlier 6.9 was not a verified critical result.</p></div>` : ''}
      ${state.providerContact ? `<div class="communications-box"><div class="finding-title">${icon('bell', 14)} Provider communication</div><div class="comm-item"><span class="comm-time">${esc(state.providerContact.contactedAt)}</span>${esc(state.providerContact.channel)} — ${esc(state.providerContact.message)}</div></div>` : ''}
      ${state.review?.resolution ? `<div class="finding-box"><div class="finding-title">${icon('file', 14)} Interference review documented</div><ul class="finding-list"><li><strong>Resolution:</strong> ${esc(state.review.resolution.label)}</li><li><strong>Rationale:</strong> ${esc(state.review.resolution.rationale)}</li></ul></div>` : ''}
      ${state.releasedResult ? `<div class="release-box"><div class="rb-title">${icon('unlock', 13)} Verified recollected result released · ${esc(state.releasedResult.releasedAt)}</div><p>${esc(state.releasedResult.values)}<br><span class="faint">${esc(state.releasedResult.note)}</span></p></div>` : ''}
    </div>
  </section>`;
}

function renderPrimaryPanel(view) {
  const s = view.session.state.scenarioId;
  if (s === 'qc-urgent-cbc') return renderQcPanel(view);
  if (s === 'identity-mismatch') return renderIdentityPanel(view);
  return renderResultPanel(view);
}

function renderTimelinePanel(view) {
  const items = [...(view.session.state.timeline || [])].reverse();
  return `<section class="panel">
    <div class="panel-head"><h3>${icon('clock', 14)} Incident timeline</h3><span class="panel-sub">${items.length} event${items.length === 1 ? '' : 's'}</span></div>
    <div class="timeline-list scroll">${items.map((t) => `<div class="timeline-item"><span class="timeline-time">${esc(t.clock)}</span><span class="timeline-dot ${esc(t.tone || 'info')}"></span><div><p class="timeline-title">${esc(t.title)}</p><p class="timeline-detail">${esc(t.detail)}</p></div></div>`).join('')}</div>
  </section>`;
}

function actionClassName(action) { return ['primary', 'evidence', 'warning', 'success', 'document', 'danger'].includes(action.kind) ? action.kind : 'primary'; }

function renderActionButton(a, view, { recommendedId, aiSuggestedId, busy }) {
  const completed = Boolean(a.completed);
  const classes = ['action-btn', actionClassName(a)];
  if (recommendedId === a.id) classes.push('recommended');
  if (aiSuggestedId === a.id && recommendedId !== a.id) classes.push('ai-suggested');
  if (completed) classes.push('done');
  const spinning = busy === a.id;
  const disabled = completed || Boolean(busy);
  return `<button type="button" class="${classes.join(' ')}" data-action="scenario-action" data-action-id="${esc(a.id)}" ${disabled ? 'disabled' : ''} title="${esc(a.description)}">
    <span class="action-top"><span class="action-ico">${spinning ? '<span class="spin"></span>' : icon(ACTION_ICON[a.id] || 'chevron', 14)}</span><span class="action-name">${esc(a.label)}</span></span>
    <span class="action-desc">${esc(a.description)}</span>
  </button>`;
}

function renderActionConsole(view) {
  const { state, completed } = controlPhase(view);
  const actions = view.availableActions || [];
  const guided = state.variant === 'guided';
  const recommendedId = guided ? view.coach?.nextActionId : null;
  // Only surface a supervisor recommendation if it came from deterministic propose_action verification.
  const lastAi = [...(view.messages || [])].reverse().find((m) => m.role === 'assistant' && m.meta?.recommendedActionId);
  const aiSuggestedId = state.variant !== 'assessment' ? lastAi?.meta?.recommendedActionId : null;
  if (completed) {
    return `<section class="panel action-console"><div class="panel-body">
      <div class="completed-bar"><div><h3>${icon('check', 15)} Shift complete — handover recorded</h3><p>The deterministic safety engine verified every release gate. Review the competency report with your educator.</p></div><div class="flex gap-8 flex-wrap"><button type="button" class="btn btn-primary btn-sm" data-action="open-report">${icon('chart', 14)} View competency report</button><button type="button" class="btn btn-secondary btn-sm" data-action="go-home">Choose another shift</button></div></div>
      <div class="completed-note small muted">${icon('info', 13)} The released values are synthetic training data. LabWatch is not a clinical device.</div>
    </div></section>`;
  }
  let coachCard = '';
  if (guided && view.coach) coachCard = `<div class="coach-card"><span class="coach-icon">${icon('sparkles', 15)}</span><div><p class="coach-title">Guided coach · next step: ${esc(view.coach.title?.replace(/^Guided coach · next step:\s*/i, '') || '')}</p><p class="coach-text">${esc(view.coach.hint)}</p></div></div>`;
  else if (state.variant === 'assessment') coachCard = `<div class="coach-card assessment"><span class="coach-icon">${icon('shield', 15)}</span><div><p class="coach-title">Assessment mode — no hints</p><p class="coach-text">Decide independently. The supervisor will not name the next step; the safety engine and your actions are recorded for the competency report.</p></div></div>`;
  else coachCard = `<div class="coach-card" style="border-color:var(--line);background:rgba(148,197,255,.035)"><span class="coach-icon" style="background:rgba(148,197,255,.07);color:var(--muted)">${icon('activity', 15)}</span><div><p class="coach-title" style="color:var(--text-soft)">Independent shift</p><p class="coach-text">No coach highlights. Use the evidence, the supervisor chat and the deterministic release gates — then complete the handover.</p></div></div>`;
  const groups = [...new Set(actions.filter((a) => a.group !== 'Shortcut').map((a) => a.group))].sort((a, b) => {
    const ia = GROUP_ORDER.indexOf(a); const ib = GROUP_ORDER.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });
  const normal = groups.map((g) => `<div class="action-group"><div class="action-group-label">${esc(g)}</div><div class="action-grid">${actions.filter((a) => a.group === g).map((a) => renderActionButton(a, view, { recommendedId, aiSuggestedId, busy: app.busy.actionId })).join('')}</div></div>`).join('');
  const shortcuts = actions.filter((a) => a.group === 'Shortcut');
  return `<section class="panel action-console">
    <div class="panel-head"><h3>${icon('zap', 14)} Your move</h3><span class="panel-sub">The AI recommends; the safety engine decides what is allowed.</span></div>
    <div class="panel-body">
      ${coachCard}
      <div class="action-groups">${normal}
        ${shortcuts.length ? `<details class="shortcut-details"><summary>${icon('alert', 13)} Unsafe shortcuts — try them and see what the safety engine does</summary><div class="action-grid">${shortcuts.map((a) => renderActionButton(a, view, { recommendedId, aiSuggestedId, busy: app.busy.actionId })).join('')}</div></details>` : ''}
      </div>
      <div class="action-hint">${icon('info', 12)} Releases and holds are enforced deterministically. An unsafe release attempt is blocked and recorded in the competency report.</div>
    </div>
  </section>`;
}

/* ---------- supervisor panel ---------- */

function latestAiRec(view) {
  const m = [...(view.messages || [])].reverse().find((x) => x.role === 'assistant' && x.meta?.recommendedActionId);
  return m?.meta?.recommendedActionId || null;
}

function renderSupervisorChat(view) {
  const messages = view.messages || [];
  const busy = app.busy.controlChat;
  const chips = CONTROL_SUGGESTIONS;
  return `<div class="tab-pane" data-pane="supervisor">
    <div class="chat-scroll" id="control-chat-scroll">
      ${messages.length ? messages.map((m) => renderChatMessage(m)).join('') : emptyChatBlock({ title: `Hi — I'm your LabWatch supervisor for “${scenarioTitle(view)}”.`, lead: 'Ask what to do next, why a release is blocked, or what the Box procedure requires. I cite the evidence I use and show my tool calls.', chips, scope: 'control' })}
      ${busy ? `<div class="msg msg-assistant"><div class="msg-head"><span class="avatar-ai" aria-hidden="true">${icon('pulse', 15)}</span><span class="msg-role">LabWatch supervisor</span><span class="engine-badge engine-model">thinking…</span></div><div class="msg-bubble"><span class="typing"><i></i><i></i><i></i></span> <span class="muted">checking evidence</span></div></div>` : ''}
    </div>
    <div class="chat-composer">
      <form class="composer-row" data-form="chat" data-scope="control" autocomplete="off">
        <textarea id="control-chat-input" class="composer-input" name="message" rows="1" maxlength="4000" placeholder="Ask your supervisor…" data-chat-input="control" aria-label="Message the LabWatch supervisor" ${busy ? 'disabled' : ''}></textarea>
        <button type="submit" class="send-btn" aria-label="Send message" ${busy ? 'disabled' : ''}>${busy ? '<span class="spin"></span>' : icon('send', 16)}</button>
      </form>
      <div class="hint-line"><span>${icon('shield', 11)} Advice is advisory; the deterministic engine blocks unsafe release.</span><span>Evidence citations follow each answer.</span></div>
    </div>
  </div>`;
}

function evidenceKindLabel(k) {
  return ({ box: 'Box evidence', 'box-local-mirror': 'Local mirror', knowledge: 'Knowledge library', 'box-report-archive': 'Box archive' }[k] || k);
}

function renderEvidenceTab(view) {
  const evidence = view.evidence || [];
  const actions = view.actions || [];
  const boxEv = evidence.filter((e) => e.kind === 'box');
  const localEv = evidence.filter((e) => e.kind === 'box-local-mirror');
  const knowEv = evidence.filter((e) => e.kind === 'knowledge');
  const gate = app.status?.box?.connected;
  const evidenceHtml = evidence.length ? evidence.map((e) => {
    const isBox = e.kind === 'box'; const local = e.kind === 'box-local-mirror';
    const openable = isBox || local || e.kind === 'knowledge';
    const action = openable ? ' data-action="open-evidence" data-kind="' + esc(e.kind) + '" data-ref="' + esc(e.ref) + '" data-title="' + esc(e.title || '') + '" data-version="' + esc(e.version || '') + '" data-file-id="' + esc(e.detail?.fileId || '') + '"' : '';
    const badge = isBox ? '<span class="source-badge verified">Box verified</span>' : local ? '<span class="source-badge fallback">Local fallback</span>' : e.kind === 'knowledge' ? '<span class="source-badge lib">Curated</span>' : '';
    return `<div class="source-card ${isBox ? 'box' : local ? 'local' : ''}" ${openable ? `role="button" tabindex="0"${action}` : ''} style="${openable ? 'cursor:pointer' : ''}">
      <span class="source-ico">${icon(isBox || local ? 'box' : 'book', 13)}</span>
      <span class="source-body"><span class="source-title">${esc(e.title || e.ref)}</span><span class="source-meta">${esc(evidenceKindLabel(e.kind))} · v${esc(e.version || '1')} · ${esc(e.backend || '')} · ${esc(fmtTime(e.createdAt))}<br>${esc(e.detail?.note || e.detail?.verifiedVia || e.ref || '')}</span></span>${badge}
    </div>`;
  }).join('') : `<div class="empty-note">No evidence retrieved yet in this shift. Ask the supervisor or use a Box evidence action; verified retrievals appear here with filename and version.</div>`;
  return `<div class="tab-pane" data-pane="evidence">
    <div class="tab-scroll">
      <div class="evidence-summary">
        <div class="stat-mini"><div class="value text-success">${boxEv.length}</div><div class="label">Box-verified</div></div>
        <div class="stat-mini"><div class="value ${localEv.length ? 'text-warn' : ''}">${localEv.length}</div><div class="label">Local fallbacks</div></div>
        <div class="stat-mini"><div class="value">${knowEv.length}</div><div class="label">Library sources</div></div>
        <div class="stat-mini"><div class="value">${actions.filter((a) => a.ok).length}</div><div class="label">Applied decisions</div></div>
      </div>
      <div class="alert ${gate ? 'alert-ok' : 'alert-warning'}"><span class="alert-icon">${icon(gate ? 'shield' : 'alert', 15)}</span><div><p class="alert-title">${gate ? 'Box connector is connected' : 'Box connector is not connected'}</p><p class="alert-text">${esc(app.status?.box?.detail || 'Connector status is loading.')}</p></div></div>
      <div class="evidence-group-title">Evidence consulted</div>
      <div class="sources">${evidenceHtml}</div>
      <div class="evidence-group-title">Decision log · ${actions.length}</div>
      ${actions.length ? actions.map((a) => `<div class="audit-item"><span class="audit-ico ${a.ok ? 'ok' : 'bad'}">${icon(a.ok ? 'check' : 'x', 12)}</span><div><div class="audit-title"><span class="mono">${esc(a.action)}</span> · ${a.ok ? 'applied' : 'blocked'}${a.penalty ? ` · −${esc(String(a.penalty))} pts` : ''}</div><div class="audit-text">${esc(a.feedback)}</div><div class="audit-meta">${esc(fmtTime(a.createdAt))}</div></div></div>`).join('') : `<div class="empty-note">No actions yet. Every applied or blocked decision will be recorded here.</div>`}
    </div>
  </div>`;
}

function renderReportTab(view) {
  if (view.report) {
    const r = view.report;
    return `<div class="tab-pane" data-pane="report"><div class="tab-scroll">
      <div class="score-preview"><div class="score-circle" style="--p:${esc(String(r.score))}"><span>${esc(String(r.score))}</span></div><div class="score-copy"><div class="score-grade">${esc(r.grade)}</div><div class="score-note">${esc(r.gradeLabel || '')}</div><div class="mt-8"><span class="pill ${r.pass ? 'pill-green' : 'pill-coral'}">${r.pass ? 'Meets standard' : 'Remediation indicated'}</span>${r.safetyFlags?.length ? ` <span class="pill pill-coral">${r.safetyFlags.length} safety event${r.safetyFlags.length === 1 ? '' : 's'}</span>` : ''}</div></div></div>
      <div class="panel-micro mb-8">Competency profile</div>
      <div class="compact-comp">${(r.competencies || []).map((c) => `<div class="compact-comp-row"><div class="cc-head"><span>${esc(c.name)}</span><span>${esc(String(c.earned))}/${esc(String(c.max))} · ${esc(String(c.pct))}%</span></div><div class="bar ${c.pct >= 80 ? '' : c.pct >= 65 ? 'amber' : 'coral'}"><i style="width:${Math.max(0, Math.min(100, c.pct))}%"></i></div></div>`).join('')}</div>
      <div class="evidence-group-title">Gaps &amp; next steps</div>
      ${(r.gaps || []).slice(0, 4).map((g) => `<div class="audit-item"><span class="audit-ico ${g.startsWith('A safety-critical') ? 'bad' : ''}">${icon('info', 12)}</span><div><div class="audit-text">${esc(g)}</div></div></div>`).join('')}
      <div class="mt-16"><button type="button" class="btn btn-primary btn-block" data-action="open-report">${icon('chart', 15)} Open full competency report</button></div>
    </div></div>`;
  }
  const assessment = view.session.state.variant === 'assessment';
  const score = view.session.score ?? 0;
  const band = scoreBand(score);
  return `<div class="tab-pane" data-pane="report"><div class="tab-scroll">
    ${assessment && view.session.status !== 'completed' ? `<div class="empty-note">${icon('shield', 14)} <strong>Assessment scoring is hidden until handover.</strong> Your decisions, blocked attempts and evidence use are being recorded deterministically. The full competency profile appears when the shift is complete.</div>` : `<div class="score-preview"><div class="score-circle" style="--p:${esc(String(score))}"><span>${esc(String(score))}</span></div><div class="score-copy"><div class="score-grade">${esc(band.grade)} · in progress</div><div class="score-note">Live deterministic score. The final competency profile, safety flags and SBAR handover are generated after successful handover.</div></div></div>`}
    <div class="empty-note">${icon('info', 13)} A full structured end-of-shift report becomes available after the handover step. Complete the shift, then review your gaps and next steps.</div>
    <div class="evidence-group-title">What the report will include</div>
    <div class="finding-box"><ul class="finding-list"><li>Competency breakdown across recognition, containment, evidence use, investigation, communication and release safety</li><li>Applied and blocked decisions with corrective feedback</li><li>Evidence used: Box filename, version, backend and connector status</li><li>Safety events and a structured SBAR handover</li></ul></div>
  </div></div>`;
}

function renderSupervisorPanel(view) {
  const tab = app.ui.controlTab;
  const tabs = [
    ['supervisor', 'Supervisor', 'sparkles'],
    ['evidence', 'Evidence', 'shield', (view.evidence || []).length],
    ['report', 'Report', 'chart'],
  ];
  return `<section class="panel supervisor-panel">
    <div class="tab-bar" role="tablist" aria-label="Supervisor panel">${tabs.map(([id, label, ic, count]) => `<button type="button" role="tab" aria-selected="${tab === id}" class="tab-btn ${tab === id ? 'active' : ''}" data-action="control-tab" data-tab="${id}">${icon(ic, 14)} ${label}${count ? ` <span class="tab-count">${count}</span>` : ''}</button>`).join('')}</div>
    <div class="tab-body">${tab === 'evidence' ? renderEvidenceTab(view) : tab === 'report' ? renderReportTab(view) : renderSupervisorChat(view)}</div>
  </section>`;
}

function renderControlView() {
  if (app.busy.starting && !app.sessionView) return `<div class="loading-block"><span class="spinner"></span>Preparing simulation…</div>`;
  if (!app.sessionView) {
    return `<div class="view control-page">
      <div class="empty-control">
        <div class="eyebrow">Simulated laboratory</div>
        <h2>Choose a shift to enter the control room.</h2>
        <p>Live QC data, specimen evidence, Box procedures and release gates appear here once you start a scenario. You can pause and return; your last shift is kept in this browser.</p>
        <div class="empty-cta-row"><button type="button" class="btn btn-primary btn-lg" data-action="quick-start">${icon('play', 16)} Start the urgent QC shift</button><a class="btn btn-secondary btn-lg" href="#/knowledge">${icon('book', 16)} Open knowledge studio</a></div>
      </div>
      <div style="margin-top:36px">${renderScenarioCards()}</div>
    </div>`;
  }
  const view = app.sessionView;
  const { state, completed } = controlPhase(view);
  const meta = view.scenario;
  const mode = state.variant || view.session.variant;
  const band = scoreBand(view.session.score ?? 0);
  return `<div class="view control-page" data-scenario="${esc(state.scenarioId)}">
    <div class="control-head">
      <div class="control-head-left">
        <a class="back-link" href="#/home">${icon('undo', 13)} All shifts</a>
        <div class="control-title-row"><h1 class="control-title">${esc(scenarioTitle(view))}</h1><span class="pill pill-coral sim-badge">${icon('dot', 8)} ${esc(meta?.simulationBadge || 'SIMULATED SHIFT')}</span><span class="pill ${mode === 'guided' ? 'pill-teal' : mode === 'independent' ? 'pill-blue' : 'pill-violet'}">${esc(MODE_LABEL[mode] || mode)}</span>${completed ? '<span class="pill pill-green">Completed</span>' : ''}</div>
        <p class="control-sub">${esc(meta?.tagline || '')} · ${esc(view.session.learnerName)} · Shift clock <span class="mono">${esc(state.clock)}</span></p>
      </div>
      <div class="control-actions">
        <span class="pill pill-muted">${icon('clock', 12)} ${esc(String(view.session.durationSec || 0))}s elapsed</span>
        <button type="button" class="btn btn-ghost btn-sm" data-action="refresh-control">${icon('refresh', 14)} Refresh</button>
        <a class="btn btn-secondary btn-sm" href="#/home">${icon('plus', 14)} Another shift</a>
      </div>
    </div>
    <div class="session-strip">
      <span><span class="live-dot"></span><strong>Simulation only</strong></span><span class="sep">·</span><span>Synthetic patient data</span><span class="sep">·</span><span>Required evidence: <strong>${esc(meta?.requiredDoc?.code)} ${esc(meta?.requiredDoc?.title)}</strong> · v${esc(meta?.requiredDoc?.version)}</span><span class="sep">·</span><span>${icon('shield', 12)} Release gates: <strong>${completed ? 'complete' : gateProgress(state).done + '/' + gateProgress(state).total}</strong></span><span class="sep">·</span><span>${icon('chart', 12)} ${completed ? esc(view.report?.grade || '') : mode === 'assessment' && !completed ? 'Score hidden until handover' : (view.session.score ?? 0) === 0 ? 'In progress · 0/100' : esc(band.grade) + ' · ' + esc(String(view.session.score ?? 0)) + '/100'}</span>
    </div>
    <div class="control-grid">
      <div class="col-stack queue-col">${renderQueuePanel(view)}${renderSpecimenPanel(view)}</div>
      <div class="col-stack main-col">
        ${renderReleaseLock(view)}
        ${renderAlertStack(state)}
        ${renderPrimaryPanel(view)}
        ${renderActionConsole(view)}
        ${renderTimelinePanel(view)}
      </div>
      <div class="col-stack supervisor-col">${renderSupervisorPanel(view)}</div>
    </div>
  </div>`;
}

/* ========================================================================== */
/* Knowledge studio                                                           */
/* ========================================================================== */

function renderKnowledgeLibraryPanel() {
  const docs = app.library?.documents || [];
  const filters = ['All', ...(app.library?.stats?.disciplinesDetail || []).map((d) => d.name)];
  const activeFilter = app.libraryFilter;
  const filtered = activeFilter === 'All' || !activeFilter ? docs : docs.filter((d) => d.discipline === activeFilter);
  const disciplines = app.library?.stats?.disciplinesDetail || [];
  return `<section class="panel library-panel">
    <div class="panel-head"><h3>${icon('book', 14)} Explore the library</h3><span class="panel-sub">${esc(String(docs.length))} documents · ${esc(String(disciplines.length))} disciplines</span></div>
    <div class="panel-body">
      <div class="discipline-list">${filters.map((f) => `<button type="button" class="discipline-btn ${activeFilter === f ? 'active' : ''}" data-action="filter-discipline" data-discipline="${esc(f)}">${esc(f === 'All' ? 'All' : f.replace(' & ', ' & '))}</button>`).join('')}</div>
      <div class="doc-list">${filtered.length ? filtered.map((d) => `<button type="button" class="doc-item" data-action="open-library-doc" data-doc-id="${esc(d.id)}"><span class="doc-title">${esc(d.title)}</span><span class="doc-meta">${esc(d.discipline)} · ${esc(d.level || 'all')} · ${esc(String(d.citationCount))} source${d.citationCount === 1 ? '' : 's'}</span></button>`).join('') : `<div class="empty-note">No documents match that filter.</div>`}</div>
    </div>
  </section>`;
}

function renderKnowledgeSide() {
  const disciplines = app.library?.stats?.disciplinesDetail || [];
  return `<aside class="knowledge-side">
    ${renderKnowledgeLibraryPanel()}
    <section class="panel quiz-card">
      <div class="panel-head"><h3>${icon('quiz', 14)} Quick quiz</h3><span class="pill pill-violet">${esc(String(app.status?.benchmark?.mcq ?? app.status?.benchmark?.total ?? 0))} MCQs</span></div>
      <div class="panel-body">
        <h3>Check your reasoning.</h3>
        <p>Original scenario-style questions with answers, explanations and sources. Your score is saved to this learner name.</p>
        <form class="quiz-controls" data-form="quiz-start">
          <select name="discipline" aria-label="Quiz discipline"><option value="">Mixed disciplines</option>${disciplines.map((d) => `<option value="${esc(d.name)}">${esc(d.name)}</option>`).join('')}</select>
          <button type="submit" class="btn btn-primary btn-block">${icon('quiz', 15)} Start a 5-question quiz</button>
        </form>
      </div>
    </section>
    <section class="panel ask-side">
      <h3>${icon('sparkles', 14)} Better answers start with a good question</h3>
      <div class="side-question-list">${KNOWLEDGE_SUGGESTIONS.map((q) => `<button type="button" class="chip-btn" data-action="chat-suggest" data-scope="knowledge" data-text="${esc(q)}" style="text-align:left">${esc(q)}</button>`).join('')}</div>
    </section>
  </aside>`;
}

function renderKnowledgeView() {
  if (!app.knowledgeSession) return `<div class="loading-block"><span class="spinner"></span>Opening the knowledge studio…</div>`;
  const view = app.knowledgeSession;
  const messages = view.messages || [];
  const busy = app.busy.knowledgeChat;
  const levels = ['auto', 'beginner', 'advanced'];
  const lib = app.library?.stats || {};
  return `<div class="view knowledge-page">
    <div class="knowledge-head">
      <div><div class="eyebrow">Knowledge studio</div><h1>Ask anything about the medical laboratory.</h1><p>Eleven disciplines, curated documents, hybrid retrieval and citations. Use the level switch to change depth; follow-up questions keep the conversation context. Training guidance only — local policy wins.</p></div>
      <div class="flex items-center gap-8 flex-wrap"><span class="pill pill-muted">${esc(String(lib.documents || 0))} documents</span><span class="pill pill-muted">${esc(String(lib.citations || 0))} cited links</span><div class="level-toggle" role="group" aria-label="Explanation level">${levels.map((l) => `<button type="button" class="level-btn ${app.knowledgeLevel === l ? 'active' : ''}" data-action="set-level" data-level="${l}" aria-pressed="${app.knowledgeLevel === l}">${esc(LEVEL_LABEL[l])}</button>`).join('')}</div><button type="button" class="btn btn-secondary btn-sm" data-action="new-knowledge-chat">${icon('plus', 14)} New chat</button></div>
    </div>
    <div class="knowledge-layout">
      <section class="panel knowledge-chat-panel">
        <div class="chat-panel-head"><div class="chat-panel-title"><span class="avatar-ai" aria-hidden="true">${icon('book', 15)}</span> Knowledge supervisor <span class="pill pill-blue">${esc(LEVEL_LABEL[app.knowledgeLevel])} depth</span></div><div class="knowledge-meta-row"><span class="pill pill-muted">${icon('shield', 11)} Cites sources</span><span class="pill pill-muted">${icon('info', 11)} Admits uncertainty</span></div></div>
        <div class="chat-scroll" id="knowledge-chat-scroll">
          ${messages.length ? messages.map((m) => renderChatMessage(m)).join('') : emptyChatBlock({ title: 'What are you studying today?', lead: 'Ask for an explanation, a comparison, an instrument troubleshooting sequence or a mechanism. I can go beginner or advanced, and I will tell you when the library does not have enough evidence.', chips: KNOWLEDGE_SUGGESTIONS, scope: 'knowledge' })}
          ${busy ? `<div class="msg msg-assistant"><div class="msg-head"><span class="avatar-ai" aria-hidden="true">${icon('pulse', 15)}</span><span class="msg-role">LabWatch supervisor</span><span class="engine-badge engine-model">thinking…</span></div><div class="msg-bubble"><span class="typing"><i></i><i></i><i></i></span> <span class="muted">retrieving evidence</span></div></div>` : ''}
        </div>
        <div class="chat-composer">
          <form class="composer-row" data-form="chat" data-scope="knowledge" autocomplete="off">
            <textarea id="knowledge-chat-input" class="composer-input" name="message" rows="1" maxlength="4000" placeholder="Ask a laboratory question…" data-chat-input="knowledge" aria-label="Ask the knowledge studio" ${busy ? 'disabled' : ''}></textarea>
            <button type="submit" class="send-btn" aria-label="Send question" ${busy ? 'disabled' : ''}>${busy ? '<span class="spin"></span>' : icon('send', 16)}</button>
          </form>
          <div class="hint-line"><span>${icon('shield', 11)} Sources appear under each answer. Local SOPs and educator review take precedence.</span><span>Enter to send · Shift+Enter for a new line</span></div>
        </div>
      </section>
      ${renderKnowledgeSide()}
    </div>
  </div>`;
}

/* ========================================================================== */
/* Reports view                                                               */
/* ========================================================================== */

function renderCompetencyBars(competencies, mode = 'report') {
  if (!competencies?.length) return '<div class="empty-note">No competency data yet.</div>';
  if (mode === 'compact') {
    return `<div class="compact-comp">${competencies.map((c) => `<div class="compact-comp-row"><div class="cc-head"><span>${esc(c.name)}</span><span>${esc(String(c.earned))}/${esc(String(c.max))} · ${esc(String(c.pct))}%</span></div><div class="bar ${c.pct >= 80 ? '' : c.pct >= 65 ? 'amber' : 'coral'}"><i style="width:${Math.max(0, Math.min(100, c.pct))}%"></i></div></div>`).join('')}</div>`;
  }
  return `<div class="competency-report-list">${competencies.map((c) => `<div class="competency-report-row"><span class="c-name">${esc(c.name)}</span><span class="bar ${c.pct >= 80 ? '' : c.pct >= 65 ? 'amber' : 'coral'}"><i style="width:${Math.max(0, Math.min(100, c.pct))}%"></i></span><span class="c-pct">${esc(String(c.pct))}%</span></div>`).join('')}</div>`;
}

function renderReportContent(report) {
  if (!report) return '<div class="empty-note">No report available.</div>';
  const safety = report.safetyFlags || [];
  const scoreTone = report.pass ? 'pill-green' : 'pill-coral';
  return `<div class="report">
    <div class="flex items-start justify-between gap-12 flex-wrap"><div><h2>${esc(report.scenario.title)}</h2><p class="report-sub">${esc(report.scenario.order)} · ${esc(report.scenario.shortTitle)} · ${esc(MODE_LABEL[report.scenario.variant] || report.scenario.variant)} · learner ${esc(report.learnerName)} · ${esc(fmtDate(report.generatedAt))}</p></div><span class="pill ${scoreTone}">${esc(report.grade)}</span></div>
    <div class="report-summary">
      <div class="summary-tile"><div class="st-label">Score</div><div class="st-value big">${esc(String(report.score))}<span class="faint" style="font-size:.65rem">/100</span></div></div>
      <div class="summary-tile"><div class="st-label">Outcome</div><div class="st-value">${esc(report.pass ? 'Meets standard' : report.status === 'completed' ? 'Remediation indicated' : 'In progress')}</div></div>
      <div class="summary-tile"><div class="st-label">Safety events</div><div class="st-value ${safety.length ? 'text-danger' : 'text-success'}">${safety.length ? esc(String(safety.length)) + ' recorded' : 'None'}</div></div>
      <div class="summary-tile"><div class="st-label">Duration</div><div class="st-value mono">${esc(report.durationLabel || fmtDuration(report.durationSec))}</div></div>
    </div>
    ${safety.length ? `<div class="alert alert-critical"><span class="alert-icon">${icon('alert', 15)}</span><div><p class="alert-title">Safety-critical attempts were blocked and recorded</p><p class="alert-text">${esc(safety.map((f) => f.flag || f.label).join(' · '))}. The deterministic simulator prevented unsafe release; educator review is required.</p></div></div>` : `<div class="alert alert-ok"><span class="alert-icon">${icon('shield', 15)}</span><div><p class="alert-title">No blocked unsafe releases</p><p class="alert-text">All simulated release decisions passed the deterministic safety gates in the order required by the scenario.</p></div></div>`}
    <div class="report-section"><h3>Competency profile</h3>${renderCompetencyBars(report.competencies || [], 'report')}</div>
    <div class="report-section report-cols">
      <div><h3>Strengths</h3><ul class="clean">${(report.strengths?.length ? report.strengths : ['No competency reached the strength threshold in this run.']).map((s) => `<li>${esc(s)}</li>`).join('')}</ul></div>
      <div><h3>Gaps &amp; remediation</h3><ul class="clean gaps">${(report.gaps?.length ? report.gaps : ['No significant gaps recorded. Continue spaced practice.']).map((s) => `<li>${esc(s)}</li>`).join('')}</ul></div>
    </div>
    <div class="report-section"><h3>Structured handover · SBAR</h3><div class="sbar-grid">
      <div class="sbar-card"><span class="sbar-letter">S</span><h4>Situation</h4><p>${esc(report.handover.situation)}</p></div>
      <div class="sbar-card"><span class="sbar-letter">B</span><h4>Background</h4><p>${esc(report.handover.background)}</p></div>
      <div class="sbar-card"><span class="sbar-letter">A</span><h4>Assessment</h4><p>${esc(report.handover.assessment)}</p></div>
      <div class="sbar-card"><span class="sbar-letter">R</span><h4>Recommendation</h4><p>${esc(report.handover.actionsTaken)} ${esc(report.handover.pending)} ${esc(report.handover.escalation)}</p></div>
    </div></div>
    ${report.releasedResult ? `<div class="release-box"><div class="rb-title">${icon('unlock', 13)} Released simulated result · ${esc(report.releasedResult.releaseDate || report.releasedResult.releasedAt || '')}</div><p>${esc(report.releasedResult.test)} · accession ${esc(report.releasedResult.accession)}<br>${esc(report.releasedResult.values)}<br><span class="faint">${esc(report.releasedResult.note || '')}</span></p></div>` : ''}
    <div class="report-section"><h3>Evidence used</h3>${(report.evidenceUsed || []).length ? `<div class="sources">${report.evidenceUsed.map((e) => `<button type="button" class="source-card ${e.kind === 'box' ? 'box' : e.kind === 'box-local-mirror' ? 'local' : ''}" data-action="open-evidence" data-kind="${esc(e.kind)}" data-ref="${esc(e.ref)}" data-title="${esc(e.title || '')}" data-version="${esc(e.version || '')}" data-file-id="${esc(e.detail?.fileId || '')}"><span class="source-ico">${icon(e.kind?.startsWith('box') ? 'box' : 'book', 13)}</span><span class="source-body"><span class="source-title">${esc(e.title || e.ref)}</span><span class="source-meta">${esc(evidenceKindLabel(e.kind))} · v${esc(e.version || '1')} · ${esc(e.backend || '')} · ${esc(e.status || '')}<br>${esc(e.detail?.note || e.detail?.verifiedVia || '')}</span></span>${e.kind === 'box' ? '<span class="source-badge verified">Box verified</span>' : e.kind === 'box-local-mirror' ? '<span class="source-badge fallback">Local fallback</span>' : '<span class="source-badge lib">Curated</span>'}</button>`).join('')}</div>` : '<div class="empty-note">No evidence recorded.</div>'}</div>
    <div class="report-section"><h3>Decision log</h3><div class="decision-log">${(report.decisionLog || []).map((d) => `<div class="decision-row ${d.ok ? '' : 'blocked'}"><div class="d-head"><span class="d-action">${d.ok ? 'APPLIED' : 'BLOCKED'} · ${esc(d.action)}</span>${d.penalty ? `<span class="d-points">−${esc(String(d.penalty))} pts</span>` : ''}</div><p class="d-feedback">${esc(d.feedback)}</p></div>`).join('')}</div></div>
    <div class="report-section"><h3>Recommended next steps</h3><ul class="clean">${(report.nextSteps || []).map((n) => `<li>${esc(n)}</li>`).join('')}</ul></div>
    <div class="report-section"><h3>Incident timeline</h3><div class="timeline-list" style="border:1px solid var(--line);border-radius:11px;overflow:hidden">${(report.timeline || []).slice().reverse().map((t) => `<div class="timeline-item"><span class="timeline-time">${esc(t.clock)}</span><span class="timeline-dot ${esc(t.tone || 'info')}"></span><div><p class="timeline-title">${esc(t.title)}</p><p class="timeline-detail">${esc(t.detail)}</p></div></div>`).join('')}</div></div>
    <div class="report-section"><p class="small faint mb-0">${esc(report.disclaimer || 'Educational training simulation. Not clinical validation or certification.')} Generated deterministically by LabWatch; no model-generated score.</p></div>
  </div>`;
}

function openReportModal(report, sessionId = null) {
  if (!report) { toast('No report is available yet. Complete the handover first.', 'warning'); return; }
  const sid = sessionId || report.sessionId;
  const body = `<div class="modal-head"><div><div class="eyebrow">Competency report</div><h2 class="modal-title">${esc(report.scenario.title)}</h2><p class="modal-sub">Generated deterministically from your decisions, evidence log and safety-gate results.</p></div><button type="button" class="modal-close" data-action="close-modal" aria-label="Close">×</button></div>
    <div class="modal-body">${renderReportContent(report)}</div>
    <div class="modal-foot"><a class="btn btn-secondary btn-sm" href="/api/sessions/${encodeURIComponent(sid)}/report.md" download>${icon('download', 14)} Download Markdown</a><button type="button" class="btn btn-secondary btn-sm" data-action="archive-report" data-session-id="${esc(sid)}">${icon('box', 14)} Archive to Box</button><button type="button" class="btn btn-primary btn-sm" data-action="close-modal">Close report</button></div>`;
  openModal(body, { size: 'modal-xl' });
}

function renderProfileCard() {
  const profile = app.reports.profile || {};
  const adaptive = app.reports.adaptive || { nextMode: 'guided', nextScenarioId: 'qc-urgent-cbc', reason: 'New learner: start with guided training.' };
  const scenario = app.scenarios?.scenarios?.find((s) => s.id === adaptive.nextScenarioId);
  const comps = profile.competencies || {};
  const compRows = Object.entries(comps).map(([name, c]) => { const p = c.max ? Math.round((c.earned / c.max) * 100) : 0; return { name, pct: p, best: c.bestPct || 0, attempts: c.attempts || 0 }; }).sort((a, b) => b.pct - a.pct);
  return `<section class="panel profile-card">
    <div>
      <div class="eyebrow">Learner profile</div>
      <h2 class="section-title" style="margin-top:8px">Competency is built shift by shift.</h2>
      <form class="profile-name-row" data-form="profile" autocomplete="off">
        <div><label class="profile-label" for="profile-name-input">Learner name</label><input id="profile-name-input" class="field-input" name="learnerName" maxlength="60" value="${esc(app.learnerName === 'Guest learner' ? '' : app.learnerName)}" placeholder="e.g., Joseph Adriel"></div>
        <button type="submit" class="btn btn-secondary btn-sm">Use this learner</button>
      </form>
      <p class="small muted" style="margin:0;line-height:1.5">Reports are grouped by this name on this LabWatch Sprite. Use a consistent name to see progress across shifts.</p>
      <div class="profile-stats">
        <div class="profile-stat"><div class="v">${esc(String(profile.attempts || 0))}</div><div class="l">Shifts recorded</div></div>
        <div class="profile-stat"><div class="v">${esc(String(profile.completed || 0))}</div><div class="l">Completed with handover</div></div>
        <div class="profile-stat"><div class="v">${esc(String(profile.averageScore || 0))}<span class="faint" style="font-size:.65rem">/100</span></div><div class="l">Average score</div></div>
      </div>
      ${compRows.length ? `<div class="mt-16"><div class="panel-micro mb-8">Aggregate competency profile</div><div class="compact-comp">${compRows.slice(0, 6).map((c) => `<div class="compact-comp-row"><div class="cc-head"><span>${esc(c.name)} <span class="faint">· best ${esc(String(c.best))}%</span></span><span>${esc(String(c.pct))}%</span></div><div class="bar ${c.pct >= 80 ? '' : c.pct >= 65 ? 'amber' : 'coral'}"><i style="width:${c.pct}%"></i></div></div>`).join('')}</div></div>` : ''}
    </div>
    <div class="adaptive-card">
      <div><div class="eyebrow">Adaptive recommendation</div><h3 style="margin-top:8px">${esc(MODE_LABEL[adaptive.nextMode] || adaptive.nextMode)} · ${esc(scenario?.title || 'Next shift')}</h3><p>${esc(adaptive.reason || '')}</p></div>
      <div class="flex gap-8 flex-wrap"><button type="button" class="btn btn-primary" data-action="start-scenario" data-scenario-id="${esc(adaptive.nextScenarioId)}" data-variant="${esc(adaptive.nextMode)}" ${app.busy.starting ? 'disabled' : ''}>${icon('play', 14)} Start recommended shift</button><a class="btn btn-ghost btn-sm" href="#/home">See all modes</a></div>
    </div>
  </section>`;
}

function renderReportDetailPanel() {
  const detail = app.reports.detail;
  if (app.reports.loading && !detail) return `<section class="panel report-preview-shell"><div class="loading-block"><span class="spinner"></span>Loading competency report…</div></section>`;
  if (!detail) return `<section class="panel report-preview-shell"><div class="report-empty">${icon('chart', 28)}<h3 style="margin:10px 0 5px">No shift selected</h3><p class="small muted">Start a simulated shift, complete the handover, and its structured competency report will appear here.</p><div class="mt-16"><a class="btn btn-primary btn-sm" href="#/home">Choose a shift</a></div></div></section>`;
  const view = detail;
  if (view.report) {
    return `<section class="panel report-preview-shell">
      ${renderReportContent(view.report)}
      <div class="report-actions"><a class="btn btn-secondary btn-sm" href="/api/sessions/${encodeURIComponent(view.session.id)}/report.md" download>${icon('download', 14)} Download Markdown</a><button type="button" class="btn btn-secondary btn-sm" data-action="archive-report" data-session-id="${esc(view.session.id)}">${icon('box', 14)} Archive to Box</button><button type="button" class="btn btn-ghost btn-sm" data-action="print-report">${icon('print', 14)} Print</button></div>
    </section>`;
  }
  const state = view.session.state;
  return `<section class="panel report-preview-shell">
    <div class="report"><div class="flex items-start justify-between gap-12 flex-wrap"><div><h2>${esc(scenarioTitle(view))}</h2><p class="report-sub">${esc(MODE_LABEL[view.session.variant] || '')} · started ${esc(fmtDate(view.session.createdAt))} · status ${esc(view.session.status)}</p></div><span class="pill pill-amber">In progress</span></div>
      <div class="alert alert-warning" style="margin-top:10px"><span class="alert-icon">${icon('clock', 15)}</span><div><p class="alert-title">This shift is not complete</p><p class="alert-text">Resume the simulation to finish the release steps and handover. The full competency report is generated only when the deterministic gates are complete.</p></div></div>
      <div class="report-section"><h3>Current alerts</h3><ul class="clean">${(state.alerts || []).map((a) => `<li>${esc(a.title)} — ${esc(a.message)}</li>`).join('') || '<li>No alerts.</li>'}</ul></div>
      <div class="report-section"><h3>Progress</h3><div class="small muted">${gateProgress(state).done} of ${gateProgress(state).total} release gates satisfied. Use the action console in the control room to continue.</div></div>
      <div class="mt-16"><button type="button" class="btn btn-primary" data-action="resume-session" data-session-id="${esc(view.session.id)}">${icon('play', 14)} Resume shift</button></div>
    </div>
  </section>`;
}

function renderReportsView() {
  if (!app.reports.loaded) return `<div class="loading-block"><span class="spinner"></span>Loading learner profile and reports…</div>`;
  const history = app.reports.history || [];
  return `<div class="view">
    <div class="page-head"><div class="eyebrow">Competency &amp; reports</div><h1>Every decision becomes a learning record.</h1><p>Review completed shifts, see strengths and gaps, and carry a structured SBAR handover forward. Scores and safety events are produced by the deterministic engine — not by the language model.</p></div>
    ${renderProfileCard()}
    <div class="reports-layout">
      <section class="panel history-panel"><div class="panel-head"><h3>${icon('clock', 14)} Shift history</h3><span class="panel-sub">${history.length} recorded</span></div><div class="panel-body">${history.length ? `<div class="history-list">${history.map((h) => `<button type="button" class="history-item ${app.reports.selectedId === h.id ? 'active' : ''}" data-action="open-history" data-session-id="${esc(h.id)}"><span class="history-order">${esc(h.order || '·')}</span><span class="history-main"><span class="history-title">${esc(h.title || 'Simulated shift')}</span><span class="history-sub">${esc(MODE_SHORT[h.variant] || h.variant || '')} · ${esc(fmtDate(h.createdAt))} · ${esc(h.status === 'completed' ? 'completed' : 'in progress')}${h.safetyEvents ? ` · ${h.safetyEvents} safety event${h.safetyEvents === 1 ? '' : 's'}` : ''}</span></span><span class="history-score">${h.score !== null && h.score !== undefined ? esc(String(h.score)) : '—'}<small>${esc(h.grade || (h.status === 'completed' ? '' : 'active'))}</small></span></button>`).join('')}</div>` : `<div class="empty-note">No shifts recorded for this learner yet. Start with the urgent QC shift — it takes a few minutes and produces a full competency report.</div><div class="mt-12"><a class="btn btn-primary btn-sm" href="#/home">Choose a shift</a></div>`}</div></section>
      ${renderReportDetailPanel()}
    </div>
  </div>`;
}

/* ========================================================================== */
/* Vault / evidence & connectors view                                         */
/* ========================================================================== */

function renderStatusCards() {
  const status = app.status;
  if (!status) return '<div class="loading-block"><span class="spinner"></span>Checking connectors…</div>';
  const box = status.box || {}; const model = status.model || {};
  const modelOnline = model.connected && (model.remainingCalls === undefined || model.remainingCalls > 0);
  const routes = (model.routes || []).map((r) => `<div class="audit-item" style="padding:5px 0"><span class="audit-ico ${r.available && !r.cooldownUntil ? 'ok' : r.available ? 'bad' : ''}">${icon(r.available ? 'dot' : 'x', 10)}</span><div><div class="audit-title">${esc(r.label)}</div><div class="audit-meta">${esc(r.model)} · ${r.available ? (r.cooldownUntil ? 'cooling down' : 'connector ready') : 'connector missing'}${r.cooldownUntil ? ` · retry after ${esc(fmtTime(r.cooldownUntil))}` : ''}</div></div></div>`).join('');
  return `<div class="vault-status-grid">
    <div class="connector-card ${box.connected ? 'online' : 'offline'}">
      <div class="connector-top"><span class="connector-name">Storage connector</span><span class="pill ${box.connected ? 'pill-green' : 'pill-amber'}">${box.connected ? 'Connected' : 'Local fallback'}</span></div>
      <h3 class="connector-title">${icon('box', 17)} Box</h3>
      <p class="connector-detail">${esc(box.detail || 'Status pending.')}</p>
      <div class="mt-12"><span class="pill pill-muted">Gateway ${box.gatewayReachable ? 'reachable' : 'unreachable'}</span>${status.runtime?.inSprite ? ' <span class="pill pill-teal">On Fly.io Sprite</span>' : ' <span class="pill pill-amber">Local preview runtime</span>'}</div>
    </div>
    <div class="connector-card ${modelOnline ? 'online' : 'offline'}">
      <div class="connector-top"><span class="connector-name">Model route</span><span class="pill ${modelOnline ? 'pill-green' : 'pill-amber'}">${modelOnline ? 'Ready' : 'Offline fallback'}</span></div>
      <h3 class="connector-title">${icon('cpu', 17)} ${esc(model.activeRoute?.label || 'No active model connector')}</h3>
      <p class="connector-detail">${esc(model.detail || '')}</p>
      <div class="mt-12 flex gap-6 flex-wrap"><span class="pill pill-muted">${esc(String(model.usage?.calls ?? 0))} / ${esc(String(model.dailyLimit ?? 0))} calls today</span><span class="pill pill-muted">${esc(String(model.remainingCalls ?? 0))} left</span></div>
      <details class="tool-trace mt-12"><summary>Route priority &amp; free-tier usage</summary><div class="trace-list">${routes}</div></details>
    </div>
    <div class="connector-card online">
      <div class="connector-top"><span class="connector-name">Independent validation</span><span class="pill pill-green">Always on</span></div>
      <h3 class="connector-title">${icon('shield', 17)} Deterministic safety engine</h3>
      <p class="connector-detail">Release gates, hold rules, identity checks and interference blocks are evaluated in code. The AI cannot bypass them, and blocked attempts are logged in the competency report.</p>
      <div class="mt-12 flex gap-6 flex-wrap"><span class="pill pill-muted">3 scenarios</span><span class="pill pill-muted">3 learner modes</span><span class="pill pill-muted">100-point rubrics</span></div>
    </div>
  </div>`;
}

function renderVaultFiles() {
  const vault = app.vault;
  if (!vault) return '<div class="loading-block"><span class="spinner"></span>Listing teaching vault…</div>';
  const files = vault.files || [];
  const extra = [];
  if (vault.evidence?.length) {
    for (const e of vault.evidence) extra.push(`<button type="button" class="vault-file" data-action="open-evidence" data-kind="${esc(e.kind)}" data-ref="${esc(e.ref)}" data-title="${esc(e.title || '')}" data-version="${esc(e.version || '')}" data-file-id="${esc(e.detail?.fileId || '')}"><span class="vf-icon">${icon('shield', 13)}</span><span class="vf-body"><span class="vf-name">${esc(e.title || e.ref)}</span><span class="vf-meta">Retrieved evidence · v${esc(e.version || '1')} · ${esc(evidenceKindLabel(e.kind))} · ${esc(fmtTime(e.createdAt))}</span></span></button>`);
  }
  const note = vault.source === 'box'
    ? 'These documents are listed live from the LabWatch Teaching Vault in Box through the Fly.io Sprites connector. Click a document to read it with its version and verification status.'
    : `Box is not connected in this runtime. The files below are the bundled local teaching mirror — they are honest previews, not Box-verified evidence. ${vault.error ? 'Connector message: ' + vault.error : ''}`;
  return `<div class="${vault.source === 'box' ? 'alert alert-ok' : 'alert alert-warning'}"><span class="alert-icon">${icon(vault.source === 'box' ? 'shield' : 'alert', 15)}</span><div><p class="alert-title">${vault.source === 'box' ? 'Verified Box vault connected' : 'Box unavailable — local mirror shown'}</p><p class="alert-text">${esc(note)}</p></div></div>
    <div class="vault-file-list mt-12">${files.length ? files.map((f) => `<button type="button" class="vault-file" data-action="open-vault-file" data-file-id="${esc(f.id)}" data-code="${esc(f.code)}" data-filename="${esc(f.name)}"><span class="vf-icon">${esc((f.code || f.name || 'LW').slice(0, 2).toUpperCase())}</span><span class="vf-body"><span class="vf-name">${esc(f.name)}</span><span class="vf-meta">${esc(f.code || '')} · version ${esc(f.version || '1')} · ${esc(f.title || '')}<br>${esc(f.source === 'box' ? 'Box item' : 'Local mirror')} · ${esc(fmtDate(f.modifiedAt))} · ${Math.max(1, Math.round((f.size || 0) / 1024))} KB</span></span><span class="pill ${f.source === 'box' ? 'pill-green' : 'pill-amber'}">${f.source === 'box' ? 'Box' : 'Mirror'}</span></button>`).join('') : '<div class="empty-note">The vault is empty. An administrator can seed it by running scripts/seed-box.js inside the Sprite.</div>'}</div>
    ${extra.length ? `<div class="evidence-group-title">Recent evidence from your current shift</div><div class="vault-file-list">${extra.join('')}</div>` : ''}`;
}

function renderEvidenceActions() {
  const view = app.sessionView;
  if (!view) return '<div class="empty-note">No active shift in this browser yet. Start a scenario and retrieve evidence; the log will appear here and in the Evidence tab.</div>';
  const evidence = app.vault?.evidence?.length ? app.vault.evidence : (view.evidence || []);
  const actions = view.actions || [];
  return `<div class="${app.status?.box?.connected ? 'alert alert-ok' : 'alert alert-warning'}"><span class="alert-icon">${icon(app.status?.box?.connected ? 'shield' : 'alert', 15)}</span><div><p class="alert-title">${app.status?.box?.connected ? 'Connector calls are live' : 'Connector unavailable or local preview'}</p><p class="alert-text">${esc(app.status?.box?.detail || '')} The evidence log shows the filename, version and backend for every retrieval — including honest local fallbacks when Box cannot be reached.</p></div></div>
    <div class="evidence-group-title">Evidence log · ${evidence.length}</div>
    ${evidence.length ? evidence.map((e) => `<div class="source-card ${e.kind === 'box' ? 'box' : e.kind === 'box-local-mirror' ? 'local' : ''}"><span class="source-ico">${icon(e.kind?.startsWith('box') ? 'box' : 'book', 13)}</span><span class="source-body"><span class="source-title">${esc(e.title || e.ref)}</span><span class="source-meta">${esc(evidenceKindLabel(e.kind))} · v${esc(e.version || '1')} · ${esc(e.backend || '')} · ${esc(fmtTime(e.createdAt))}<br>${esc(e.detail?.note || e.detail?.verifiedVia || e.ref || '')}</span></span>${e.kind === 'box' ? '<span class="source-badge verified">Box verified</span>' : e.kind === 'box-local-mirror' ? '<span class="source-badge fallback">Local fallback</span>' : ''}</div>`).join('') : '<div class="empty-note">No evidence retrieved in this shift yet.</div>'}
    <div class="evidence-group-title">Action log · ${actions.length}</div>
    ${actions.length ? actions.slice().reverse().map((a) => `<div class="audit-item"><span class="audit-ico ${a.ok ? 'ok' : 'bad'}">${icon(a.ok ? 'check' : 'x', 12)}</span><div><div class="audit-title"><span class="mono">${esc(a.action)}</span> · ${a.ok ? 'applied' : 'blocked'}${a.penalty ? ` · −${esc(String(a.penalty))} pts` : ''}</div><div class="audit-text">${esc(a.feedback)}</div><div class="audit-meta">${esc(fmtTime(a.createdAt))}</div></div></div>`).join('') : '<div class="empty-note">No decisions recorded in this session yet.</div>'}`;
}

function renderArchitecture() {
  return `<section class="panel" style="margin-top:15px">
    <div class="panel-head"><h3>${icon('branch', 14)} Architecture &amp; trust boundaries</h3><span class="panel-sub">Fly.io Sprites · Sprites 2 connector gateway</span></div>
    <div class="panel-body">
      <div class="architecture">
        <div class="arch-row">
          <div class="arch-node accent"><strong>Learner browser</strong><span>Responsive control room, knowledge studio, quizzes and reports. Hash-routed single-page UI.</span></div>
          <div class="arch-arrow">→</div>
          <div class="arch-node accent"><strong>LabWatch service on a Sprite</strong><span>Node.js HTTP server, SQLite session store, deterministic simulator, hybrid retrieval and agent orchestrator.</span></div>
        </div>
        <div class="arch-row" style="grid-template-columns:1fr">
          <div class="arch-arrow">↓</div>
        </div>
        <div class="arch-row">
          <div class="arch-node"><strong>Deterministic safety engine</strong><span>Independent code decides whether holds can lift and results can release. Blocks overrides and records every unsafe attempt.</span></div>
          <div class="arch-node"><strong>Hybrid retrieval</strong><span>Local BM25 + hashed concept vectors + section reranking over 66 curated documents. No external embedding API or model download.</span></div>
          <div class="arch-node"><strong>Agent + tool loop</strong><span>OpenAI-compatible model route with tool calling, evidence prefetch, citation validation and explicit offline fallback.</span></div>
        </div>
        <div class="arch-row" style="grid-template-columns:1fr"><div class="arch-arrow">↓</div></div>
        <div class="arch-row two">
          <div class="arch-node box"><strong>Sprites connector → Box</strong><span>Reads the LabWatch Teaching Vault (procedures, checklists, synthetic QC records) through <span class="mono">sprite.internal</span>. OAuth credential held by Fly.io; no Box token in the Sprite.</span></div>
          <div class="arch-node"><strong>Sprites connector → model provider</strong><span>Primary Groq gpt-oss-20b, fallback Groq gpt-oss-120b, then OpenRouter free model. Connector policy is scoped to the <span class="mono">labwatch</span> Sprite prefix and chat-completions endpoints only.</span></div>
        </div>
      </div>
      <div class="arch-legend"><span><i class="legend-dot teal"></i> Application logic</span><span><i class="legend-dot green"></i> Off-Sprite credentials via gateway</span><span><i class="legend-dot amber"></i> Deterministic safety boundary</span></div>
      <p class="infra-note"><strong>Honest failure behaviour:</strong> if Box is unreachable, evidence is labelled as a bundled local teaching mirror and never marked Box-verified. If the model route is rate-limited or unavailable, the chat switches to an explicitly labelled, non-AI grounded extract; the simulator and safety engine continue to work.</p>
    </div>
  </section>`;
}

function renderVaultView() {
  return `<div class="view">
    <div class="page-head"><div class="flex items-start justify-between gap-16 flex-wrap"><div><div class="eyebrow">Evidence &amp; connectors</div><h1>Show your work — including the wiring.</h1><p>LabWatch's Box integration is part of the product, not a demo prop. This page shows connector health, the real teaching vault, the evidence and action log, and where every trust boundary sits.</p></div><button type="button" class="btn btn-secondary btn-sm" data-action="refresh-vault">${icon('refresh', 14)} Refresh connectors &amp; vault</button></div></div>
    ${renderStatusCards()}
    <div class="vault-layout">
      <section class="panel"><div class="panel-head"><h3>${icon('box', 14)} LabWatch Teaching Vault</h3><span class="panel-sub">${app.vault?.source === 'box' ? 'Live from Box' : 'Local teaching mirror'}</span></div><div class="panel-body">${renderVaultFiles()}</div></section>
      <section class="panel"><div class="panel-head"><h3>${icon('clipboard', 14)} Evidence &amp; action log</h3><span class="panel-sub">Current browser shift</span></div><div class="panel-body">${renderEvidenceActions()}</div></section>
    </div>
    ${renderArchitecture()}
  </div>`;
}

/* ========================================================================== */
/* Quiz and action-option modals                                              */
/* ========================================================================== */

function renderActionOptionsModal(action) {
  const body = `<div class="modal-head"><div><div class="eyebrow">Document your decision</div><h2 class="modal-title">${esc(action.label)}</h2><p class="modal-sub">${esc(action.description || '')}</p></div><button type="button" class="modal-close" data-action="close-modal" aria-label="Close">×</button></div>
    <form data-form="doc-option" data-action-id="${esc(action.id)}">
      <div class="modal-body"><div class="option-list">${(action.options || []).map((o) => `<label class="option-row"><input type="radio" name="docOption" value="${esc(o.id)}" required><span>${esc(o.label)}</span></label>`).join('')}</div><p class="small faint" style="margin:11px 0 0;line-height:1.45">Choose the entry that fits the evidence. The deterministic engine records your choice and whether it is supported.</p></div>
      <div class="modal-foot"><button type="button" class="btn btn-ghost" data-action="close-modal">Cancel</button><button type="submit" class="btn btn-primary">Record decision</button></div>
    </form>`;
  openModal(body, { size: 'modal-lg' });
}

function renderQuizModal() {
  const q = app.quiz;
  if (!q) return;
  if (q.finished) {
    const sum = q.summary || { score: 0, total: q.total, percent: 0 };
    const body = `<div class="modal-head"><div><div class="eyebrow">Quick quiz complete</div><h2 class="modal-title">${esc(String(sum.percent))}% · ${esc(String(sum.score))} of ${esc(String(sum.total))} correct</h2><p class="modal-sub">${sum.percent >= 80 ? 'Strong reasoning. Review any missed explanations before your next shift.' : 'Review the explanations and try another set — retrieval and reasoning improve with deliberate practice.'}</p></div><button type="button" class="modal-close" data-action="close-modal" aria-label="Close">×</button></div>
      <div class="modal-body"><div class="quiz-summary"><div class="big-score">${esc(String(sum.score))} / ${esc(String(sum.total))}</div><p>Saved to ${esc(app.learnerName)}'s learning record. Quizzes are formative practice, not a proctored examination.</p></div></div>
      <div class="modal-foot"><button type="button" class="btn btn-secondary" data-action="quiz-restart" data-discipline="${esc(q.discipline === 'Mixed' ? '' : q.discipline)}">Another 5 questions</button><button type="button" class="btn btn-primary" data-action="close-modal">Done</button></div>`;
    setModalContent(body, 'modal-lg');
    return;
  }
  const item = q.questions[q.index];
  const res = q.result;
  const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
  const options = item.options.map((opt, idx) => {
    let cls = '';
    if (res) cls = idx === res.correctIndex ? 'correct' : idx === res.selectedIndex ? 'incorrect' : '';
    return `<button type="button" class="quiz-opt ${cls}" data-action="quiz-answer" data-index="${idx}" ${res || app.busy.quiz ? 'disabled' : ''}><span class="q-letter">${letters[idx] || idx + 1}</span><span>${esc(opt)}</span></button>`;
  }).join('');
  const feedback = res ? `<div class="quiz-feedback ${res.correct ? 'correct' : 'incorrect'}"><strong>${res.correct ? 'Correct.' : 'Not quite.'} ${esc(res.correctOption)}</strong>${esc(res.explanation || '')}${res.sourceUrls?.length ? `<div class="small" style="margin-top:7px">${res.sourceUrls.slice(0, 3).map((u, i) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">Source ${i + 1}</a>`).join(' · ')}</div>` : ''}</div>` : '';
  const body = `<div class="modal-head"><div><div class="eyebrow">Quick quiz · ${esc(q.discipline)}</div><h2 class="modal-title">Question ${esc(String(q.index + 1))} of ${esc(String(q.total))}</h2><p class="modal-sub">Choose the best answer. Explanations cite sources; the benchmark spans all 11 disciplines.</p></div><button type="button" class="modal-close" data-action="close-modal" aria-label="Close">×</button></div>
    <div class="modal-body">
      <div class="quiz-progress"><span>${esc(item.discipline)} · ${esc(item.difficulty)}</span><span>${esc(String(q.index + 1))} / ${esc(String(q.total))}</span></div>
      <p class="quiz-question">${esc(item.question)}</p>
      <div class="quiz-options">${options}</div>${feedback}
    </div>
    <div class="modal-foot"><button type="button" class="btn btn-ghost" data-action="close-modal">Close</button>${res ? `<button type="button" class="btn btn-primary" data-action="quiz-next">${q.index + 1 >= q.total ? 'See results' : 'Next question'} ${icon('arrow', 14)}</button>` : ''}</div>`;
  setModalContent(body, 'modal-lg');
}

/* ========================================================================== */
/* Onboarding modal                                                           */
/* ========================================================================== */

function showOnboarding() {
  const name = app.learnerName === 'Guest learner' ? '' : app.learnerName;
  const body = `<div class="modal-head"><div><div class="eyebrow">Welcome to LabWatch</div><h2 class="modal-title" style="margin-top:7px">Meet your 24/7 laboratory supervisor.</h2></div><button type="button" class="modal-close" data-action="close-modal" aria-label="Close">×</button></div>
    <div class="modal-body">
      <p class="muted" style="font-size:.88rem;line-height:1.55">A simulated teaching lab with real evidence discipline. You'll run a shift while an AI supervisor helps you reason — and a deterministic safety engine blocks unsafe release.</p>
      <div class="onboarding-list">
        <div class="onboarding-item"><span class="oi">1</span><span><strong>Start with the urgent CBC.</strong> QC has failed, a STAT specimen is waiting, and the clock is running.</span></div>
        <div class="onboarding-item"><span class="oi">2</span><span><strong>Ask your supervisor.</strong> It retrieves the procedure from the real Box teaching vault and cites it — filename and version visible.</span></div>
        <div class="onboarding-item"><span class="oi">3</span><span><strong>Make the safe call.</strong> Hold, investigate, document and release only when the safety gates open. Every decision is scored.</span></div>
      </div>
      <label class="profile-label" for="onboarding-name">Learner name for reports (optional)</label>
      <input id="onboarding-name" class="field-input" maxlength="60" placeholder="e.g., Joseph Adriel" value="${esc(name)}">
      <p class="small faint" style="margin:6px 0 0">Stored only in this browser and in this training Sprite. No real patient information is involved.</p>
    </div>
    <div class="modal-foot"><button type="button" class="btn btn-ghost" data-action="onboarding-explore">Explore on my own</button><button type="button" class="btn btn-primary btn-lg" data-action="onboarding-start">${icon('play', 15)} Start the urgent QC shift</button></div>`;
  openModal(body, { size: 'modal-lg' });
}

function saveOnboardingName() {
  const input = document.getElementById('onboarding-name');
  if (input && input.value.trim()) {
    app.learnerName = input.value.trim().slice(0, 60);
    store.set('lw_learner', app.learnerName);
  }
}

/* ========================================================================== */
/* Async actions                                                              */
/* ========================================================================== */

function setSessionView(view) {
  app.sessionView = view;
  app.sessionId = view.session.id;
  store.set('lw_session', app.sessionId);
}

async function startScenario(scenarioId, variant) {
  if (app.busy.starting) return;
  const storedName = store.get('lw_learner');
  if (storedName) app.learnerName = storedName;
  app.busy.starting = true;
  render();
  try {
    const data = await api('/api/sessions', { method: 'POST', body: { mode: 'scenario', scenarioId, variant, learnerName: app.learnerName } });
    setSessionView(data);
    app.busy.starting = false;
    app.ui.controlTab = 'supervisor'; app.ui.chartLevel = 'L2'; app.ui.scrollChat = true;
    if (document.getElementById('modal-root').classList.contains('open')) closeModal();
    if (app.view === 'control') { render(); if (location.hash !== '#/control') history.replaceState(null, '', '#/control'); }
    else { go('control'); }
    if (app.learnerName === 'Guest learner') toast('Running as Guest learner. Set your name in Competency later to keep a personal history.', 'info', { title: 'Shift started' });
  } catch (err) {
    app.busy.starting = false;
    toast(err.message, 'danger', { title: 'Could not start the shift' });
    render();
  }
}

async function loadControlData() {
  if (app.sessionId && app.sessionView?.session?.id === app.sessionId) return;
  if (!app.sessionId) { app.sessionView = null; return; }
  try {
    app.sessionView = await api(`/api/sessions/${encodeURIComponent(app.sessionId)}`);
  } catch (err) {
    if (err.status === 404) {
      app.sessionId = null; app.sessionView = null; store.del('lw_session');
    } else {
      app.sessionId = null; app.sessionView = null; store.del('lw_session');
      toast('The previous shift could not be restored. Start a new shift.', 'warning');
    }
  }
}

async function createKnowledgeSession() {
  const data = await api('/api/sessions', { method: 'POST', body: { mode: 'knowledge', learnerName: app.learnerName, level: app.knowledgeLevel } });
  app.knowledgeSession = data;
  store.set('lw_knowledge_session', data.session.id);
  app.ui.scrollChat = true;
}

async function loadKnowledgeData() {
  if (app.knowledgeSession) return;
  const stored = store.get('lw_knowledge_session');
  if (stored) {
    try { app.knowledgeSession = await api(`/api/sessions/${encodeURIComponent(stored)}`); app.ui.scrollChat = true; return; } catch { store.del('lw_knowledge_session'); }
  }
  try { await createKnowledgeSession(); } catch (err) { app.knowledgeSession = null; app.knowledgeError = err.message; }
}

async function loadReportDetail(sessionId) {
  app.reports.selectedId = sessionId;
  try {
    app.reports.detail = await api(`/api/sessions/${encodeURIComponent(sessionId)}`);
  } catch (err) {
    toast(err.message, 'danger', { title: 'Could not load that shift' });
    app.reports.detail = null;
  }
}

async function loadReportsData(force = false) {
  if (app.reports.loading) return;
  if (!force && app.reports.loaded) {
    // Refresh history on each entry so new shifts appear.
  }
  app.reports.loading = true;
  app.reports.loaded = false;
  render();
  try {
    const data = await api(`/api/profile?name=${encodeURIComponent(app.learnerName)}`);
    app.reports.profile = data.profile;
    app.reports.adaptive = data.adaptive;
    app.reports.history = data.history || [];
    if (!app.reports.selectedId || !app.reports.history.some((h) => h.id === app.reports.selectedId)) {
      app.reports.selectedId = app.reports.history[0]?.id || null;
      app.reports.detail = null;
    }
    if (app.reports.selectedId) await loadReportDetail(app.reports.selectedId);
    app.reports.loaded = true;
  } catch (err) {
    app.reports.loaded = true;
    toast(err.message, 'danger', { title: 'Could not load learner reports' });
  } finally {
    app.reports.loading = false;
    if (app.view === 'reports') render();
  }
}

async function loadVaultData(refresh = false) {
  try {
    const sid = app.sessionId ? `&sessionId=${encodeURIComponent(app.sessionId)}` : '';
    app.vault = await api(`/api/vault?${refresh ? 'refresh=1&' : ''}${sid}`.replace(/\?&/, '?'));
  } catch (err) {
    app.vault = { source: 'error', connected: false, files: [], evidence: [], error: err.message };
  }
}

async function doScenarioAction(actionId, payload = {}) {
  if (app.busy.actionId || !app.sessionView) return;
  app.busy.actionId = actionId;
  render();
  try {
    const data = await api(`/api/sessions/${encodeURIComponent(app.sessionView.session.id)}/action`, { method: 'POST', body: { actionId, payload } });
    app.sessionView = data.view;
    app.busy.actionId = null;
    const r = data.result;
    const kind = r.kind === 'danger' ? 'danger' : r.kind === 'warning' ? 'warning' : r.ok ? 'success' : 'info';
    toast(r.feedback, kind, { title: r.ok ? (r.completed ? 'Shift complete' : 'Applied') : 'Blocked by the safety engine' });
    if (r.completed) {
      closeModal();
      render();
      if (data.view.report) setTimeout(() => openReportModal(data.view.report, data.view.session.id), 250);
    } else {
      render();
    }
    refreshStatus();
  } catch (err) {
    app.busy.actionId = null;
    toast(err.message, 'danger', { title: 'Action failed' });
    render();
  }
}

async function doChat(scope, message) {
  const text = String(message || '').trim();
  if (!text) return;
  const busyKey = scope === 'knowledge' ? 'knowledgeChat' : 'controlChat';
  const view = scope === 'knowledge' ? app.knowledgeSession : app.sessionView;
  if (!view || app.busy[busyKey]) return;
  if (text.length > 4000) { toast('Message is too long (4000 characters max).', 'warning'); return; }
  app.busy[busyKey] = true;
  app.ui.scrollChat = true;
  render();
  try {
    const data = await api(`/api/sessions/${encodeURIComponent(view.session.id)}/chat`, {
      method: 'POST', body: { message: text, level: scope === 'knowledge' ? app.knowledgeLevel : 'auto' },
    });
    if (scope === 'knowledge') app.knowledgeSession = data.view;
    else { app.sessionView = data.view; app.sessionId = data.view.session.id; }
    app.busy[busyKey] = false;
    app.ui.scrollChat = true;
    render();
    refreshStatus();
  } catch (err) {
    app.busy[busyKey] = false;
    toast(err.message, err.status === 429 ? 'warning' : 'danger', { title: err.status === 429 ? 'Conversation limit' : 'Supervisor unavailable' });
    render();
  }
}

function flushPendingKnowledgeAsk() {
  if (app.view !== 'knowledge' || !app.knowledgeSession || !app.pendingKnowledgeAsk) return;
  const q = app.pendingKnowledgeAsk;
  app.pendingKnowledgeAsk = null;
  if (!app.busy.knowledgeChat) doChat('knowledge', q);
}

function askFromHome(question) {
  const q = String(question || '').trim();
  if (!q) return;
  app.pendingKnowledgeAsk = q;
  if (app.view === 'knowledge') flushPendingKnowledgeAsk();
  else go('knowledge');
}

async function fetchSourceOpen(btn) {
  // handled by click handler for open-source / open-evidence
}

async function startQuiz(discipline = '') {
  if (app.busy.quiz) return;
  app.busy.quiz = true;
  try {
    const data = await api('/api/quiz/start', { method: 'POST', body: { discipline, count: 5, learnerName: app.learnerName } });
    app.quiz = { quizId: data.quizId, questions: data.questions, total: data.total, index: 0, result: null, finished: false, summary: null, discipline: data.discipline };
    app.busy.quiz = false;
    renderQuizModal();
  } catch (err) {
    app.busy.quiz = false;
    if (err.status === 503 || err.code === 'benchmark_not_ready') toast('The quiz benchmark is still loading. Try again in a moment.', 'info', { title: 'Quiz unavailable' });
    else toast(err.message, 'warning', { title: 'Quiz unavailable' });
  }
}

async function answerQuiz(index) {
  const q = app.quiz;
  if (!q || q.result || app.busy.quiz) return;
  app.busy.quiz = true;
  try {
    const res = await api('/api/quiz/answer', { method: 'POST', body: { quizId: q.quizId, questionId: q.questions[q.index].id, selectedIndex: index, learnerName: app.learnerName } });
    q.result = res;
    if (res.finished) { q.finished = true; q.summary = res.summary; }
    app.busy.quiz = false;
    renderQuizModal();
  } catch (err) {
    app.busy.quiz = false;
    toast(err.message, 'warning', { title: 'Could not record answer' });
  }
}

function nextQuiz() {
  const q = app.quiz;
  if (!q) return;
  if (q.index + 1 >= q.total || q.finished) { q.finished = true; renderQuizModal(); return; }
  q.index += 1; q.result = null; renderQuizModal();
}

async function archiveReport(sessionId, btn) {
  if (app.busy.archive) return;
  app.busy.archive = sessionId;
  if (btn) { btn.disabled = true; btn.dataset.originalLabel = btn.dataset.originalLabel || btn.innerHTML; btn.innerHTML = '<span class="spin"></span> Archiving…'; }
  try {
    const res = await api(`/api/sessions/${encodeURIComponent(sessionId)}/archive-report`, { method: 'POST', body: {} });
    app.busy.archive = null;
    toast(`Saved “${res.filename}” to Box folder “${res.folderName}” through the Sprites connector.`, 'success', { title: 'Report archived to Box' });
    if (btn) { btn.disabled = true; btn.innerHTML = `${icon('check', 14)} Archived to Box`; }
    if (app.sessionView?.session.id === sessionId) {
      try { app.sessionView = await api(`/api/sessions/${encodeURIComponent(sessionId)}`); } catch { /* ignore */ }
    }
    refreshStatus(true);
  } catch (err) {
    app.busy.archive = null;
    toast(err.message, 'danger', { title: 'Box archive failed' });
    if (btn) { btn.disabled = false; btn.innerHTML = btn.dataset.originalLabel || `${icon('box', 14)} Archive to Box`; }
  }
}

/* ========================================================================== */
/* Router                                                                     */
/* ========================================================================== */

async function enterView(view, { scroll = true } = {}) {
  app.view = view;
  if (view === 'control') await loadControlData();
  else if (view === 'knowledge') await loadKnowledgeData();
  else if (view === 'reports') { await loadReportsData(); }
  else if (view === 'vault') { await Promise.all([loadVaultData(false), refreshStatus(true)]); }
  render();
  if (view === 'knowledge') flushPendingKnowledgeAsk();
  if (scroll) window.scrollTo({ top: 0, behavior: 'instant' });
  if (view === 'control' || view === 'knowledge') app.ui.scrollChat = true;
  if (view === 'control' || view === 'knowledge') requestAnimationFrame(() => { document.querySelectorAll('.chat-scroll').forEach((el) => { el.scrollTop = el.scrollHeight; }); });
}

function render() {
  if (!app.booted) return;
  updateTopbar();
  document.querySelectorAll('#main-nav a').forEach((a) => {
    const active = a.dataset.route === app.view;
    a.classList.toggle('active', active);
    if (active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  const root = document.getElementById('main-content');
  let html = '';
  if (app.view === 'home') html = renderHome();
  else if (app.view === 'control') html = renderControlView();
  else if (app.view === 'knowledge') html = renderKnowledgeView();
  else if (app.view === 'reports') html = renderReportsView();
  else if (app.view === 'vault') html = renderVaultView();
  root.innerHTML = `<div class="view">${html}</div>`;
  if (app.ui.scrollChat) {
    app.ui.scrollChat = false;
    requestAnimationFrame(() => { document.querySelectorAll('.chat-scroll').forEach((el) => { el.scrollTop = el.scrollHeight; }); });
  }
}

/* ========================================================================== */
/* Event handlers                                                             */
/* ========================================================================== */

document.addEventListener('click', async (event) => {
  const backdrop = event.target.closest('[data-modal-backdrop]');
  if (backdrop && event.target === backdrop) { closeModal(); return; }
  const actionEl = event.target.closest('[data-action]');
  if (!actionEl) return;
  const action = actionEl.dataset.action;
  if (action === 'dismiss-toast') { actionEl.closest('.toast')?.remove(); return; }
  if (['start-scenario', 'quick-start', 'open-report', 'open-modal'].includes(action)) event.preventDefault();
  if (actionEl.tagName === 'A') return;

  switch (action) {
    case 'quick-start': closeModal(); startScenario('qc-urgent-cbc', 'guided'); break;
    case 'show-onboarding': showOnboarding(); break;
    case 'onboarding-start': saveOnboardingName(); closeModal(); startScenario('qc-urgent-cbc', 'guided'); break;
    case 'onboarding-explore': saveOnboardingName(); store.set('lw_onboarded', '1'); closeModal(); break;
    case 'start-scenario': closeModal(); startScenario(actionEl.dataset.scenarioId, actionEl.dataset.variant || 'guided'); break;
    case 'ask-suggestion': askFromHome(actionEl.dataset.question); break;
    case 'chart-level': app.ui.chartLevel = actionEl.dataset.level === 'L1' ? 'L1' : 'L2'; render(); break;
    case 'control-tab': app.ui.controlTab = ['supervisor', 'evidence', 'report'].includes(actionEl.dataset.tab) ? actionEl.dataset.tab : 'supervisor'; app.ui.scrollChat = app.ui.controlTab === 'supervisor'; render(); break;
    case 'scenario-action': {
      const view = app.sessionView; if (!view || app.busy.actionId) break;
      const def = (view.availableActions || []).find((a) => a.id === actionEl.dataset.actionId);
      if (!def || def.completed) break;
      if (def.options) renderActionOptionsModal(def);
      else await doScenarioAction(def.id, {});
      break;
    }
    case 'chat-suggest': {
      const scope = actionEl.dataset.scope === 'knowledge' ? 'knowledge' : 'control';
      doChat(scope, actionEl.dataset.text);
      break;
    }
    case 'refresh-control': {
      if (app.sessionView) { try { app.sessionView = await api(`/api/sessions/${encodeURIComponent(app.sessionView.session.id)}`); } catch { /* ignore */ } }
      await refreshStatus(true); render();
      break;
    }
    case 'go-home': closeModal(); go('home'); break;
    case 'open-report': {
      const report = app.sessionView?.report;
      if (report) openReportModal(report, app.sessionView.session.id);
      else toast('Complete the handover to generate the report.', 'info');
      break;
    }
    case 'open-source': openSourceFromMessage(actionEl.dataset.msgId, actionEl.dataset.sid, app.view === 'knowledge' ? 'knowledge' : app.view === 'control' ? 'control' : null); break;
    case 'open-source-direct': {
      if (actionEl.dataset.fileId || actionEl.dataset.code) openBoxDoc({ fileId: actionEl.dataset.fileId, code: actionEl.dataset.code });
      else if (actionEl.dataset.docId) openKnowledgeDoc(actionEl.dataset.docId);
      break;
    }
    case 'open-evidence': {
      const kind = actionEl.dataset.kind; const ref = actionEl.dataset.ref;
      if (kind === 'knowledge') openKnowledgeDoc(ref);
      else if (kind === 'box' || kind === 'box-local-mirror') openBoxDoc({ code: ref, fileId: actionEl.dataset.fileId });
      else if (kind === 'box-report-archive') openBoxDoc({ filename: ref });
      else toast('This evidence type has no preview.', 'info');
      break;
    }
    case 'open-library-doc': openKnowledgeDoc(actionEl.dataset.docId); break;
    case 'open-vault-file': openBoxDoc({ fileId: actionEl.dataset.fileId, code: actionEl.dataset.code, filename: actionEl.dataset.filename }); break;
    case 'filter-discipline': app.libraryFilter = actionEl.dataset.discipline || 'All'; render(); break;
    case 'set-level': app.knowledgeLevel = ['auto', 'beginner', 'advanced'].includes(actionEl.dataset.level) ? actionEl.dataset.level : 'auto'; store.set('lw_knowledge_level', app.knowledgeLevel); render(); break;
    case 'new-knowledge-chat': {
      if (app.busy.knowledgeChat) break;
      try { await createKnowledgeSession(); app.view = 'knowledge'; render(); } catch (err) { toast(err.message, 'danger', { title: 'Could not start a new chat' }); }
      break;
    }
    case 'open-history': await loadReportDetail(actionEl.dataset.sessionId); render(); break;
    case 'resume-session': {
      const id = actionEl.dataset.sessionId; if (!id) break;
      try { const v = await api(`/api/sessions/${encodeURIComponent(id)}`); setSessionView(v); closeModal(); app.ui.controlTab = 'supervisor'; app.ui.scrollChat = true; go('control'); } catch (err) { toast(err.message, 'danger'); }
      break;
    }
    case 'archive-report': await archiveReport(actionEl.dataset.sessionId, actionEl); break;
    case 'print-report': window.print(); break;
    case 'refresh-vault': await Promise.all([loadVaultData(true), refreshStatus(true)]); render(); toast('Connector status and Box vault refreshed.', 'info'); break;
    case 'quiz-answer': await answerQuiz(Number(actionEl.dataset.index)); break;
    case 'quiz-next': nextQuiz(); break;
    case 'quiz-restart': await startQuiz(actionEl.dataset.discipline || ''); break;
    case 'close-modal': closeModal(); break;
    default: break;
  }
});

document.addEventListener('submit', async (event) => {
  const form = event.target.closest('form[data-form]');
  if (!form) return;
  event.preventDefault();
  const formType = form.dataset.form;
  if (formType === 'ask') {
    const input = form.querySelector('input[name="question"]');
    const q = input?.value.trim(); if (!q) return; askFromHome(q);
    return;
  }
  if (formType === 'chat') {
    const scope = form.dataset.scope === 'knowledge' ? 'knowledge' : 'control';
    const input = form.querySelector('textarea[name="message"]');
    const msg = input?.value.trim(); if (!msg) return;
    if (input) input.value = '';
    await doChat(scope, msg);
    return;
  }
  if (formType === 'doc-option') {
    const selected = form.querySelector('input[name="docOption"]:checked');
    if (!selected) return;
    const actionId = form.dataset.actionId;
    closeModal();
    const payload = actionId === 'document_review' ? { resolution: selected.value } : { cause: selected.value };
    await doScenarioAction(actionId, payload);
    return;
  }
  if (formType === 'profile') {
    const input = form.querySelector('input[name="learnerName"]');
    app.learnerName = (input?.value || '').trim().slice(0, 60) || 'Guest learner';
    store.set('lw_learner', app.learnerName);
    app.reports.selectedId = null; app.reports.detail = null; app.reports.loaded = false;
    app.reports.profile = null; app.reports.adaptive = null; app.reports.history = [];
    await loadReportsData(true);
    toast(`Reports now grouped under “${app.learnerName}”.`, 'success', { title: 'Learner updated' });
    return;
  }
  if (formType === 'quiz-start') {
    const sel = form.querySelector('select[name="discipline"]');
    await startQuiz(sel?.value || '');
    return;
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    const root = document.getElementById('modal-root');
    if (root.classList.contains('open')) { closeModal(); return; }
  }
  const target = event.target.closest?.('[data-chat-input]');
  if (target && event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    target.closest('form')?.requestSubmit();
  }
  if ((event.key === 'Enter' || event.key === ' ') && event.target.matches?.('[role="button"][data-action]')) {
    event.preventDefault();
    event.target.click();
  }
});

document.addEventListener('pointerover', (event) => {
  const pt = event.target.closest?.('[data-qc-point]');
  if (!pt) return;
  const out = document.getElementById('qc-readout');
  if (out) out.textContent = `Run ${pt.dataset.run} · ${pt.dataset.level} ${pt.dataset.val} · z ${pt.dataset.z}`;
});

window.addEventListener('hashchange', async () => {
  if (!app.booted) return;
  await enterView(readRoute());
});

/* ========================================================================== */
/* Boot                                                                       */
/* ========================================================================== */

async function boot() {
  try {
    const [s, l, sc] = await Promise.allSettled([api('/api/status'), api('/api/library'), api('/api/scenarios')]);
    if (s.status === 'fulfilled') app.status = s.value;
    if (l.status === 'fulfilled') app.library = l.value;
    if (sc.status === 'fulfilled') app.scenarios = sc.value;
    if (!app.library) app.library = { stats: { documents: 0, disciplines: 0, citations: 0, disciplinesDetail: [] }, documents: [] };
    if (!app.scenarios) app.scenarios = { scenarios: [] };
    const route = readRoute();
    app.view = route;
    if (route === 'control') await loadControlData();
    else if (route === 'knowledge') await loadKnowledgeData();
    else if (route === 'reports') { await loadReportsData(); }
    else if (route === 'vault') { await Promise.all([loadVaultData(false), refreshStatus(true)]); }
    app.booted = true;
    render();
    document.getElementById('boot-screen')?.classList.add('is-hidden');
    if (route === 'knowledge') flushPendingKnowledgeAsk();
    if (route === 'control' || route === 'knowledge') { app.ui.scrollChat = true; requestAnimationFrame(() => { document.querySelectorAll('.chat-scroll').forEach((el) => { el.scrollTop = el.scrollHeight; }); }); }
    if (route === 'home' && store.get('lw_onboarded') !== '1') {
      setTimeout(() => { if (app.view === 'home' && !app.ui.modalOpen) showOnboarding(); }, 450);
    }
  } catch (err) {
    app.booted = true;
    document.getElementById('boot-screen')?.classList.add('is-hidden');
    document.getElementById('main-content').innerHTML = `<div class="view"><div class="empty-control"><div class="eyebrow">LabWatch</div><h2>The service could not finish starting.</h2><p>${esc(err.message || 'Unexpected error')}</p><a class="btn btn-primary" href="#/home">Try again</a></div></div>`;
  }
}

boot();
