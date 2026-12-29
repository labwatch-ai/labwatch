#!/usr/bin/env node
// Optional browser QA + screenshot harness. Requires playwright-core and Microsoft Edge (or Chromium).
// Run from repo root:  node scripts/browser-qa.js --base=https://labwatch-caqrw.sprites.app
// Writes docs/qa/<label>.json and docs/screenshots/*.png. Uses the live model for two chat turns by design.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
const arg = (name, fallback) => { const hit = args.find((a) => a.startsWith(`--${name}=`)); return hit ? hit.slice(name.length + 3) : fallback; };
const BASE = arg('base', 'https://labwatch-caqrw.sprites.app').replace(/\/$/, '');
const LABEL = arg('label', 'live-ui-qa');
const SHOTS = arg('shots', 'docs/screenshots');
const OUT = arg('out', `docs/qa/${LABEL}.json`);
const EDGE = process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(path.dirname(OUT), { recursive: true });

const LEARNER = 'Adriel Joseph';
const results = { base: BASE, label: LABEL, startedAt: new Date().toISOString(), checks: {}, timings: {}, console: { errors: [], pageErrors: [] }, screenshots: [] };
const failures = [];
const check = (name, ok, detail) => { results.checks[name] = { ok: Boolean(ok), detail }; if (!ok) failures.push(`${name}: ${detail}`); return ok; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function timed(fn) { const t = Date.now(); const value = await fn(); return { value, ms: Date.now() - t }; }
async function fetchTimed(url, options) { const t = Date.now(); const res = await fetch(url, options); const text = await res.text(); let json; try { json = JSON.parse(text); } catch { json = null; } return { ms: Date.now() - t, status: res.status, json, text }; }
async function shot(page, name) { const file = path.join(SHOTS, name); await page.screenshot({ path: file, fullPage: false }); results.screenshots.push(path.relative(process.cwd(), file).replace(/\\/g, '/')); return file; }
async function waitNoModal(page) { await page.waitForFunction(() => !document.querySelector('.modal-root.open'), null, { timeout: 15000 }).catch(() => {}); }
async function getLastAssistant(page, scope) {
  return page.evaluate((scope) => {
    const sel = scope === 'knowledge' ? '.knowledge-chat-panel .msg-assistant' : '#control-chat-scroll .msg-assistant';
    const list = [...document.querySelectorAll(sel)];
    const last = list[list.length - 1];
    if (!last) return null;
    const bubble = last.querySelector('.msg-bubble');
    const badge = last.querySelector('.engine-badge');
    return { text: bubble?.innerText || '', badge: badge?.innerText || '', messageCount: list.length };
  }, scope);
}
async function sourceInfo(page, scope) {
  return page.evaluate((scope) => {
    const root = scope === 'knowledge' ? '.knowledge-chat-panel' : '#control-chat-scroll';
    const cards = [...document.querySelectorAll(`${root} .source-card`)].slice(-6);
    return cards.map((c) => ({ title: c.querySelector('.source-title')?.innerText || '', meta: c.querySelector('.source-meta')?.innerText || '', text: c.innerText.replace(/\s+/g, ' ').slice(0, 220) }));
  }, scope);
}

async function runDesktop(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await ctx.addInitScript((name) => { localStorage.setItem('lw_onboarded', '1'); localStorage.setItem('lw_learner', name); }, LEARNER);
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') results.console.errors.push(m.text().slice(0, 300)); });
  page.on('pageerror', (e) => results.console.pageErrors.push(e.message.slice(0, 300)));

  // ---------- Home ----------
  const homeTiming = await timed(async () => {
    await page.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForSelector('.scenario-card', { timeout: 30000 });
    await page.waitForTimeout(700);
  });
  results.timings.homeInteractiveMs = homeTiming.ms;
  const nav = await page.evaluate(() => { const n = performance.getEntriesByType('navigation')[0]; return n ? { domContentLoadedMs: Math.round(n.domContentLoadedEventEnd), loadMs: Math.round(n.loadEventEnd), transferSize: n.transferSize } : null; });
  results.timings.homeNavigation = nav;
  const homeText = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  check('home_renders_three_scenarios', (await page.locator('.scenario-card').count()) === 3, `${await page.locator('.scenario-card').count()} cards`);
  check('home_shows_content_stats', /66\s*docs/.test(homeText) && /220\s*Q/.test(homeText) && /200\s*links/.test(homeText), 'expected 66 docs / 200 links / 220 Q on the home page');
  const footerLinks = await page.locator('.footer-links a').evaluateAll((els) => els.map((e) => ({ text: (e.innerText || '').trim(), href: e.href })));
  check('footer_links_to_demo_and_source', footerLinks.some((l) => /\/demo\/?$/.test(l.href)) && footerLinks.some((l) => /github\.com\/labwatch-ai\/labwatch/.test(l.href)), JSON.stringify(footerLinks.map((l) => l.text)));
  await shot(page, '01-home.png');

  // ---------- Knowledge studio ----------
  await page.locator('#main-nav a[data-route="knowledge"]').click();
  await page.waitForSelector('#knowledge-chat-input', { timeout: 30000 });
  await page.waitForTimeout(500);
  const kStart = Date.now();
  await page.locator('#knowledge-chat-input').fill('Explain the 1-3s Westgard rule and what to do when it fires.');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('.knowledge-chat-panel .msg-assistant').length >= 1, null, { timeout: 120000 });
  await page.waitForFunction(() => !document.querySelector('#knowledge-chat-input')?.disabled, null, { timeout: 120000 });
  await page.waitForTimeout(500);
  results.timings.knowledgeModelTurnMs = Date.now() - kStart;
  const kMsg = await getLastAssistant(page, 'knowledge');
  const kSources = await sourceInfo(page, 'knowledge');
  check('knowledge_gets_assistant_answer', Boolean(kMsg && kMsg.text.length > 80), `answer length ${kMsg?.text.length || 0}`);
  check('knowledge_live_model_engine', /^AI ·/.test(kMsg?.badge || '') && !/offline/i.test(kMsg?.badge || ''), `engine badge: ${kMsg?.badge || 'missing'}`);
  check('knowledge_has_sources', kSources.length >= 1, `${kSources.length} source cards`);
  const kCiteButtons = await page.locator('.knowledge-chat-panel .cite-btn').count();
  check('knowledge_has_clickable_citations', kCiteButtons >= 1, `${kCiteButtons} [S#] buttons`);
  results.knowledge = { answerLength: kMsg?.text.length || 0, badge: kMsg?.badge, sources: kSources, citationButtons: kCiteButtons, answerExcerpt: (kMsg?.text || '').slice(0, 380) };
  await shot(page, '02-knowledge.png');
  if (kSources.length) {
    await page.locator('.knowledge-chat-panel .source-card').first().click();
    await page.waitForSelector('.modal-root.open .doc-content', { timeout: 20000 });
    await page.waitForTimeout(350);
    results.knowledge.sourceModalTitle = (await page.locator('.modal-root.open .modal-title').innerText()).slice(0, 120);
    await shot(page, '03-source-modal.png');
    await page.locator('.modal-root.open .modal-close').click();
    await waitNoModal(page);
    await page.waitForTimeout(700);
  }

  // ---------- Formative quiz ----------
  await page.locator('form[data-form="quiz-start"] button[type="submit"]').click();
  await page.waitForSelector('.modal-root.open .quiz-options', { timeout: 25000 });
  await page.waitForTimeout(800);
  const quizT0 = Date.now();
  let firstFeedback = null;
  for (let i = 0; i < 5; i += 1) {
    await page.locator('.modal-root.open .quiz-opt').first().click();
    if (i < 4) {
      await page.waitForSelector('.modal-root.open .quiz-feedback', { timeout: 25000 });
      if (i === 0) {
        firstFeedback = (await page.locator('.modal-root.open .quiz-feedback').innerText()).replace(/\s+/g, ' ').slice(0, 300);
        await shot(page, '04-quiz-feedback.png');
      }
      await page.locator('.modal-root.open [data-action="quiz-next"]').click();
      await page.waitForTimeout(350);
    } else {
      await page.waitForSelector('.modal-root.open .quiz-summary', { timeout: 25000 });
    }
  }
  results.timings.quizFiveAnswersMs = Date.now() - quizT0;
  const quizSummary = (await page.locator('.modal-root.open .quiz-summary').innerText()).replace(/\s+/g, ' ').slice(0, 220);
  results.quiz = { firstFeedback, summary: quizSummary };
  check('quiz_answers_show_feedback', Boolean(firstFeedback && /Correct\.|Not quite\./.test(firstFeedback)), firstFeedback || 'no feedback');
  check('quiz_reaches_summary', /\/ 5/.test(quizSummary), quizSummary);
  await shot(page, '05-quiz-summary.png');
  await page.locator('.modal-root.open [data-action="close-modal"]').last().click();
  await waitNoModal(page);

  // ---------- Vault / connectors ----------
  await page.locator('#main-nav a[data-route="vault"]').click();
  await page.waitForSelector('.vault-file-list', { timeout: 30000 });
  await page.waitForTimeout(900);
  const vaultText = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  const vaultFiles = await page.locator('.vault-file').count();
  results.vault = { files: vaultFiles, excerpt: vaultText.slice(0, 700) };
  check('vault_lists_nine_teaching_files', vaultFiles === 9, `${vaultFiles} files`);
  check('vault_reports_live_box', /Box connected/i.test(vaultText) && /Live from Box/i.test(vaultText) && /Gateway reachable/i.test(vaultText), 'expected Box connected + Gateway reachable + Live from Box');
  await shot(page, '06-vault-connectors.png');

  // ---------- Scenario A: guided shift with real supervisor turn + Box evidence ----------
  await page.locator('#main-nav a[data-route="home"]').click();
  await page.waitForSelector('.scenario-card', { timeout: 20000 });
  await page.locator('[data-action="start-scenario"][data-scenario-id="qc-urgent-cbc"][data-variant="guided"]').first().click();
  await page.waitForSelector('.control-title', { timeout: 40000 });
  await page.waitForTimeout(1000);
  results.scenario = { initialCoach: (await page.locator('.coach-card').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 240) };
  await shot(page, '07-control-room.png');
  const sStart = Date.now();
  await page.locator('#control-chat-input').fill('Use your tools to inspect the current simulated state and recommend the next safe action. Cite the real Box procedure you consulted, including filename and version.');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('#control-chat-scroll .msg-assistant').length >= 1, null, { timeout: 120000 });
  await page.waitForFunction(() => !document.querySelector('#control-chat-input')?.disabled, null, { timeout: 120000 });
  await page.waitForTimeout(700);
  results.timings.scenarioModelTurnMs = Date.now() - sStart;
  const sMsg = await getLastAssistant(page, 'control');
  const sSources = await sourceInfo(page, 'control');
  const sTrace = await page.evaluate(() => [...document.querySelectorAll('#control-chat-scroll .msg-assistant')].slice(-1)[0]?.innerText || '');
  check('scenario_gets_supervisor_answer', Boolean(sMsg && sMsg.text.length > 60), `answer length ${sMsg?.text.length || 0}`);
  check('scenario_live_model_engine', /^AI ·/.test(sMsg?.badge || '') && !/offline/i.test(sMsg?.badge || ''), `engine badge: ${sMsg?.badge || 'missing'}`);
  check('scenario_box_evidence_present', sSources.some((s) => /Box/i.test(s.text) && /LW-QC-001/.test(s.text)), JSON.stringify(sSources.map((s) => s.text.slice(0, 70))));
  results.scenario.chat = { badge: sMsg?.badge, answerLength: sMsg?.text.length || 0, sources: sSources, traceExcerpt: sTrace.slice(0, 250), answerExcerpt: (sMsg?.text || '').slice(0, 420) };
  await shot(page, '08-supervisor-answer.png');
  await page.locator('[data-action="control-tab"][data-tab="evidence"]').click();
  await page.waitForTimeout(700);
  const evidenceText = (await page.locator('[data-pane="evidence"]').innerText().catch(() => '')).replace(/\s+/g, ' ');
  results.scenario.evidenceTab = evidenceText.slice(0, 500);
  check('scenario_evidence_tab_shows_box_verification', /Box verified/i.test(evidenceText), 'expected a Box verified evidence row');
  await shot(page, '09-evidence-tab.png');
  await page.locator('[data-action="control-tab"][data-tab="supervisor"]').click();
  await page.waitForTimeout(500);

  async function clickAction(id, option = null) {
    const btn = page.locator(`[data-action="scenario-action"][data-action-id="${id}"]`);
    await btn.waitFor({ state: 'visible', timeout: 20000 });
    if (await btn.isDisabled()) return { skipped: true, reason: 'disabled' };
    const t = Date.now();
    await btn.click();
    if (option) {
      await page.waitForSelector('.modal-root.open form[data-form="doc-option"]', { timeout: 15000 });
      await page.locator(`.modal-root.open input[name="docOption"][value="${option}"]`).check();
      await page.locator('.modal-root.open form[data-form="doc-option"] button[type="submit"]').click();
    }
    await page.waitForTimeout(900);
    return { ms: Date.now() - t };
  }
  // The supervisor turn auto-retrieved LW-QC-001 and credited the evidence gate. Retrieve only if still pending.
  const retrieveBtn = page.locator('[data-action="scenario-action"][data-action-id="retrieve_procedure"]');
  if (await retrieveBtn.count() && !(await retrieveBtn.isDisabled())) await clickAction('retrieve_procedure');
  const actionResults = {};
  for (const id of ['inspect_qc', 'place_hold', 'notify_requester', 'inspect_analyzer', 'prepare_fresh_control']) actionResults[id] = await clickAction(id);
  actionResults.document_corrective_action = await clickAction('document_corrective_action', 'expired_open_vial_control');
  actionResults.release_cbc = await clickAction('release_cbc');
  await page.waitForTimeout(500);
  const beforeHandover = (await page.locator('.coach-card').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200);
  actionResults.complete_handover = await clickAction('complete_handover');
  results.scenario.actions = actionResults;
  results.scenario.coachBeforeHandover = beforeHandover;
  await page.waitForSelector('.modal-root.open .modal-title', { timeout: 25000 });
  await page.waitForTimeout(700);
  const reportText = (await page.locator('.modal-root.open').innerText()).replace(/\s+/g, ' ');
  check('completed_shift_opens_report', /Competency report/i.test(reportText) && /The Rejected Run/i.test(reportText), reportText.slice(0, 180));
  check('clean_shift_scores_100', /100\s*\/\s*100|100%|Exemplary/i.test(reportText), reportText.slice(0, 280));
  results.report = { textExcerpt: reportText.slice(0, 1200) };
  await shot(page, '10-competency-report.png');
  // Archive to Box (real write through the connector)
  let archive = { attempted: false };
  const archiveBtn = page.locator('.modal-root.open [data-action="archive-report"]').first();
  if (await archiveBtn.count()) {
    archive.attempted = true;
    const t = Date.now();
    await archiveBtn.click();
    try {
      await page.waitForFunction(() => {
        const btns = [...document.querySelectorAll('.modal-root.open [data-action="archive-report"]')];
        return btns.some((b) => /Archived to Box/i.test(b.innerText || '')) || [...document.querySelectorAll('.toast')].some((x) => /Report archived to Box|archive failed|Box archive failed/i.test(x.innerText || ''));
      }, null, { timeout: 45000 });
    } catch { /* record below */ }
    await page.waitForTimeout(600);
    const toasts = await page.locator('.toast').allInnerTexts();
    const btnText = await archiveBtn.innerText().catch(() => '');
    archive = { attempted: true, ms: Date.now() - t, toasts: toasts.map((x) => x.replace(/\s+/g, ' ').slice(0, 260)), buttonText: btnText.replace(/\s+/g, ' ').slice(0, 100) };
    check('report_archive_to_box', /Archived to Box/i.test(btnText) || toasts.some((x) => /Report archived to Box/i.test(x)), JSON.stringify(archive).slice(0, 300));
  }
  results.archive = archive;
  await shot(page, '11-report-archived.png');
  await page.locator('.modal-root.open .modal-close').click();
  await waitNoModal(page);
  await page.waitForTimeout(500);

  // Reports page
  await page.locator('#main-nav a[data-route="reports"]').click();
  await page.waitForSelector('.profile-card', { timeout: 25000 });
  await page.waitForTimeout(1200);
  const reportsText = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  const historyCount = await page.locator('.history-item').count();
  results.reportsPage = { historyCount, excerpt: reportsText.slice(0, 600) };
  check('reports_page_shows_completed_history', historyCount >= 1 && /100/.test(await page.locator('.history-panel').innerText().catch(() => '')), `history items: ${historyCount}`);
  await shot(page, '12-reports-page.png');

  // ---------- Hosted demo page ----------
  const demoPage = await ctx.newPage();
  demoPage.on('console', (m) => { if (m.type() === 'error') results.console.errors.push('demo: ' + m.text().slice(0, 300)); });
  demoPage.on('pageerror', (e) => results.console.pageErrors.push('demo: ' + e.message.slice(0, 300)));
  await demoPage.goto(BASE + '/demo/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await demoPage.waitForSelector('h1', { timeout: 20000 });
  await demoPage.waitForFunction(() => {
    const v = document.querySelector('video');
    return v && v.readyState >= 1 && Number.isFinite(v.duration) && v.duration > 0;
  }, null, { timeout: 30000 }).catch(() => {});
  const demoInfo = await demoPage.evaluate(() => {
    const v = document.querySelector('video');
    return {
      title: document.title,
      heading: document.querySelector('h1')?.innerText || '',
      video: v ? { duration: Number(v.duration.toFixed(2)), width: v.videoWidth, height: v.videoHeight, readyState: v.readyState, src: v.currentSrc } : null,
      source: document.querySelector('video source')?.getAttribute('src') || '',
      demoLinks: [...document.querySelectorAll('a')].filter((a) => /github\.com\/labwatch-ai\/labwatch/.test(a.href)).length,
    };
  });
  results.demoPage = demoInfo;
  check('demo_page_heading', /LABWATCH/i.test(demoInfo.heading) && /seconds/i.test(demoInfo.heading), demoInfo.heading);
  check('demo_video_playable_60_to_90s', Boolean(demoInfo.video && demoInfo.video.duration >= 60 && demoInfo.video.duration <= 90 && demoInfo.video.width === 1440), JSON.stringify(demoInfo.video));
  check('demo_page_links_source', demoInfo.demoLinks >= 1, `source links: ${demoInfo.demoLinks}`);
  await demoPage.screenshot({ path: path.join(SHOTS, '15-demo-page.png'), fullPage: false });
  results.screenshots.push(path.relative(process.cwd(), path.join(SHOTS, '15-demo-page.png')).replace(/\\/g, '/'));
  await demoPage.close();

  // ---------- Mobile responsiveness ----------
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 2 });
  await mctx.addInitScript((name) => { localStorage.setItem('lw_onboarded', '1'); localStorage.setItem('lw_learner', name); }, LEARNER);
  const mp = await mctx.newPage();
  mp.on('console', (m) => { if (m.type() === 'error') results.console.errors.push('mobile: ' + m.text().slice(0, 300)); });
  mp.on('pageerror', (e) => results.console.pageErrors.push('mobile: ' + e.message.slice(0, 300)));
  await mp.goto(BASE + '/', { waitUntil: 'networkidle', timeout: 60000 });
  await mp.waitForSelector('.scenario-card', { timeout: 20000 });
  await mp.waitForTimeout(600);
  const mHomeOverflow = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('mobile_home_no_horizontal_overflow', mHomeOverflow <= 1, `overflow ${mHomeOverflow}px`);
  await mp.screenshot({ path: path.join(SHOTS, '13-mobile-home.png'), fullPage: false });
  results.screenshots.push(path.relative(process.cwd(), path.join(SHOTS, '13-mobile-home.png')).replace(/\\/g, '/'));
  await mp.locator('[data-action="start-scenario"][data-scenario-id="qc-urgent-cbc"][data-variant="guided"]').first().click();
  await mp.waitForSelector('.control-title', { timeout: 40000 });
  await mp.waitForTimeout(1100);
  const mControlOverflow = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('mobile_control_no_horizontal_overflow', mControlOverflow <= 1, `overflow ${mControlOverflow}px`);
  check('mobile_navigation_visible', await mp.locator('#main-nav').isVisible(), 'nav not visible');
  await mp.screenshot({ path: path.join(SHOTS, '14-mobile-control.png'), fullPage: false });
  results.screenshots.push(path.relative(process.cwd(), path.join(SHOTS, '14-mobile-control.png')).replace(/\\/g, '/'));
  results.mobile = { homeOverflow: mHomeOverflow, controlOverflow: mControlOverflow };

  await ctx.close();
  await mctx.close();
}

try {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  await runDesktop(browser);
  await browser.close();
} catch (err) {
  failures.push(`fatal: ${err.message}`);
  results.fatal = err.message;
}
// API latency checks + final state
try {
  results.api = {};
  let statusJson = null;
  for (const [name, pathName] of [['health', '/api/health'], ['status', '/api/status?refresh=1'], ['librarySearch', '/api/library/search?q=hemolysis%20potassium'], ['vault', '/api/vault']]) {
    const r = await fetchTimed(BASE + pathName, { headers: { 'User-Agent': 'LabWatch-QA/1.0' }, signal: AbortSignal.timeout(90000) });
    results.api[name] = { ms: r.ms, status: r.status, ok: r.status >= 200 && r.status < 300 };
    check(`api_${name}`, r.status >= 200 && r.status < 300, `HTTP ${r.status}`);
    if (name === 'status') statusJson = r.json;
  }
  try {
    const r = await fetch(BASE + '/demo/labwatch-demo.mp4', { headers: { Range: 'bytes=0-1023', 'User-Agent': 'LabWatch-QA/1.0' }, signal: AbortSignal.timeout(60000) });
    const buf = await r.arrayBuffer();
    results.demoVideoRange = { status: r.status, contentType: r.headers.get('content-type'), contentRange: r.headers.get('content-range'), bytes: buf.byteLength };
    check('demo_video_range_stream', r.status === 206 && /video\/mp4/.test(r.headers.get('content-type') || '') && buf.byteLength === 1024, JSON.stringify(results.demoVideoRange));
  } catch (err) {
    check('demo_video_range_stream', false, err.message);
  }
  if (statusJson) {
    const st = statusJson;
    results.liveState = {
      boxConnected: st.box?.connected, boxLabel: st.box?.label, modelConnected: st.model?.connected,
      activeRoute: st.model?.activeRoute?.label, modelUsageCalls: st.model?.usage?.calls, remainingCalls: st.model?.remainingCalls,
      boxGatewayReachable: st.box?.gatewayReachable,
    };
    check('live_box_connected', st.box?.connected === true, st.box?.label || 'not connected');
    check('live_model_connected', st.model?.connected === true, st.model?.activeRoute?.label || 'not connected');
    check('live_box_gateway_reachable', st.box?.gatewayReachable === true, 'gateway not reachable');
  }
} catch (err) {
  failures.push(`api probe failed: ${err.message}`);
}
check('no_console_errors', results.console.errors.length === 0, results.console.errors.slice(0, 5).join(' | '));
check('no_page_errors', results.console.pageErrors.length === 0, results.console.pageErrors.slice(0, 5).join(' | '));
results.finishedAt = new Date().toISOString();
results.failures = failures;
results.pass = failures.length === 0;
fs.writeFileSync(OUT, JSON.stringify(results, null, 2));
console.log(`Browser QA ${results.pass ? 'PASSED' : 'FAILED'} — ${Object.values(results.checks).filter((c) => c.ok).length}/${Object.keys(results.checks).length} checks`);
for (const [name, c] of Object.entries(results.checks)) console.log(`${c.ok ? 'PASS' : 'FAIL'} ${name}${c.ok ? '' : ' — ' + c.detail}`);
if (results.timings) console.log('Timings:', JSON.stringify(results.timings));
if (results.liveState) console.log('Live state:', JSON.stringify(results.liveState));
console.log('Screenshots:', results.screenshots.join(', '));
console.log('Report:', OUT);
process.exitCode = failures.length ? 1 : 0;
