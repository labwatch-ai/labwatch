#!/usr/bin/env node
// Records the 60–90s captioned LabWatch demo against the live deployment.
// Requirements: playwright-core + Microsoft Edge or Chromium. Playwright's ffmpeg is used for the WebM recording.
// Raw video is saved to docs/demo/raw; the final WebM is copied to docs/demo/labwatch-demo.webm.
// Convert to MP4 (H.264) with a full ffmpeg build; see docs/DEMO.md.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const BASE = (process.env.LW_BASE || 'https://labwatch-caqrw.sprites.app').replace(/\/$/, '');
const EDGE = process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const RAW_DIR = path.resolve('docs/demo/raw');
const OUT_WEBM = path.resolve('docs/demo/labwatch-demo.webm');
const TIMINGS = path.resolve('docs/demo/recording-timings.json');
fs.rmSync(RAW_DIR, { recursive: true, force: true });
fs.mkdirSync(RAW_DIR, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const events = [];
const mark = (name) => { events.push({ name, atMs: Date.now() - startedAt }); };
const startedAt = Date.now();

async function overlay(page, html, { full = false } = {}) {
  await page.evaluate(({ html, full }) => {
    let el = document.getElementById('demo-overlay');
    if (!el) {
      el = document.createElement('div');
      el.id = 'demo-overlay';
      document.body.appendChild(el);
    }
    if (full) {
      el.style.cssText = 'position:fixed;inset:0;z-index:2147483646;display:flex;flex-direction:column;justify-content:center;padding:84px 100px;font-family:Inter,Segoe UI,system-ui,sans-serif;background:radial-gradient(1100px 620px at 78% 18%,rgba(56,189,248,.20),transparent 60%),radial-gradient(900px 560px at 12% 86%,rgba(45,212,191,.16),transparent 62%),#061019;color:#f2f7ff;transition:opacity .55s ease;';
    } else {
      el.style.cssText = 'position:fixed;left:22px;bottom:20px;z-index:2147483646;max-width:880px;padding:13px 17px 14px;border-radius:13px;background:rgba(5,15,26,.92);border:1px solid rgba(45,212,191,.32);box-shadow:0 18px 50px rgba(0,0,0,.55);backdrop-filter:blur(12px);font-family:Inter,Segoe UI,system-ui,sans-serif;color:#eaf6ff;transition:opacity .35s ease;pointer-events:none;';
    }
    el.innerHTML = html;
  }, { html, full });
}
async function caption(page, kicker, text) {
  const safe = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  await overlay(page, `<div style="font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:#5eead4;font-weight:800;margin-bottom:5px">${safe(kicker)}</div><div style="font-size:17px;line-height:1.45;font-weight:560;letter-spacing:.005em">${safe(text)}</div>`);
}
async function hideOverlay(page) { await page.evaluate(() => { const el = document.getElementById('demo-overlay'); if (el) el.remove(); }); }

async function titleCard(page) {
  await overlay(page, `
    <div style="font-size:12px;letter-spacing:.22em;text-transform:uppercase;color:#5eead4;font-weight:800;margin-bottom:26px">Fly.io Hack-mas 2026 · Sprites × Box</div>
    <div style="font-size:92px;font-weight:850;letter-spacing:-.055em;line-height:.95;display:flex;align-items:center;gap:22px">
      <span style="display:inline-flex;width:84px;height:84px;align-items:center;justify-content:center;border-radius:22px;background:linear-gradient(140deg,rgba(45,212,191,.22),rgba(56,189,248,.18));border:1px solid rgba(94,234,212,.38);box-shadow:0 0 60px rgba(45,212,191,.25)">
        <svg viewBox="0 0 40 40" width="50" height="50" fill="none"><path d="M2 21h8l3.5-10 6 20 4.5-14 3 4h11" stroke="#5eead4" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="34" cy="21" r="2.4" fill="#7dd3fc"/></svg>
      </span>
      LABWATCH
    </div>
    <div style="font-size:37px;font-weight:620;letter-spacing:-.03em;margin-top:34px;color:#f4f9ff">An AI lab supervisor that <span style="color:#5eead4">never leaves the bench.</span></div>
    <div style="font-size:19px;line-height:1.6;color:#a9bfd4;margin-top:26px;max-width:780px">A rejected QC run. A mismatched specimen. A misleading critical result.<br/>Train the judgement — grounded in real Box evidence and hard safety gates.</div>
    <div style="display:flex;gap:12px;margin-top:40px;flex-wrap:wrap">
      <span style="font-size:13px;padding:7px 12px;border-radius:999px;border:1px solid rgba(94,234,212,.3);color:#99f6e4;background:rgba(6,78,59,.22)">Box connector</span>
      <span style="font-size:13px;padding:7px 12px;border-radius:999px;border:1px solid rgba(125,211,252,.26);color:#bae6fd;background:rgba(12,74,110,.22)">Groq + OpenRouter via Sprites</span>
      <span style="font-size:13px;padding:7px 12px;border-radius:999px;border:1px solid rgba(167,139,250,.28);color:#ddd6fe;background:rgba(76,29,149,.2)">Educational · synthetic data only</span>
    </div>
    <div style="position:absolute;left:100px;bottom:64px;font-size:14px;color:#7d96ad">labwatch-caqrw.sprites.app &nbsp;·&nbsp; github.com/labwatch-ai/labwatch</div>` , { full: true });
}
async function endCard(page) {
  await overlay(page, `
    <div style="font-size:12px;letter-spacing:.22em;text-transform:uppercase;color:#5eead4;font-weight:800;margin-bottom:24px">Built for Fly.io Hack-mas 2026</div>
    <div style="font-size:76px;font-weight:850;letter-spacing:-.05em;line-height:.95">LABWATCH</div>
    <div style="font-size:27px;font-weight:600;letter-spacing:-.02em;margin-top:22px;color:#f4f9ff">Evidence-grounded. Safety-gated. Built on Sprites.</div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:38px;max-width:980px">
      <div style="padding:18px 20px;border-radius:14px;border:1px solid rgba(94,234,212,.24);background:rgba(8,27,40,.7)"><div style="font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:#5eead4;font-weight:800">Live app</div><div style="font-size:20px;margin-top:7px;font-weight:650">labwatch-caqrw.sprites.app</div></div>
      <div style="padding:18px 20px;border-radius:14px;border:1px solid rgba(125,211,252,.22);background:rgba(8,27,40,.7)"><div style="font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:#7dd3fc;font-weight:800">Public source</div><div style="font-size:20px;margin-top:7px;font-weight:650">github.com/labwatch-ai/labwatch</div></div>
    </div>
    <div style="font-size:17px;line-height:1.6;color:#a9bfd4;margin-top:30px;max-width:900px">Box + Groq + OpenRouter connectors · no provider keys on the Sprite<br/>66 curated teaching docs · 11 disciplines · 220 original MCQs + 24 behavioural items<br/>3 deterministic safety-gated simulations · competency reports</div>
    <div style="font-size:13px;color:#7d96ad;margin-top:28px">Educational simulation only. Not a clinical device; not clinically validated; no real patient data. Local policies always take precedence.</div>`, { full: true });
}

const browser = await chromium.launch({ executablePath: EDGE, headless: true });
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 }, recordVideo: { dir: RAW_DIR, size: { width: 1440, height: 900 } },
});
await ctx.addInitScript(() => { localStorage.setItem('lw_onboarded', '1'); localStorage.setItem('lw_learner', 'Adriel Joseph'); });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.error('PAGEERROR', e.message));
try {
  // ---------- intro: home + title card ----------
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForSelector('.scenario-card', { timeout: 40000 });
  await page.waitForTimeout(1400);
  mark('home_ready');
  await titleCard(page);
  await page.waitForTimeout(3900);
  await hideOverlay(page);
  await page.waitForTimeout(250);
  mark('title_done');
  await caption(page, '01 · The problem', 'A STAT CBC is waiting. The 1-3s QC rule has rejected the run. Urgency is not a release criterion.');
  await page.waitForTimeout(3300);
  mark('home_caption_done');

  // ---------- scenario ----------
  await page.locator('[data-action="start-scenario"][data-scenario-id="qc-urgent-cbc"][data-variant="guided"]').first().click();
  await page.waitForSelector('.control-title', { timeout: 45000 });
  await page.waitForTimeout(1200);
  mark('control_ready');
  await hideOverlay(page);
  await caption(page, '02 · Grounded supervisor', 'The supervisor retrieves LW-QC-001 v2.1 from the real Box vault through a Fly.io Sprites connector — and shows its work.');
  await page.waitForTimeout(2800);
  mark('control_caption_done');

  // chat: type prompt and wait for live model answer
  await page.locator('#control-chat-input').fill('');
  await page.locator('#control-chat-input').pressSequentially('What should I do next, and why? Cite the Box procedure — include its file name and version.', { delay: 16 });
  await page.waitForTimeout(350);
  await page.keyboard.press('Enter');
  // Keep the page header in view while the supervisor answer streams; the chat pane has its own scroll.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForFunction(() => document.querySelectorAll('#control-chat-scroll .msg-assistant').length >= 1, null, { timeout: 120000 });
  await page.waitForFunction(() => !document.querySelector('#control-chat-input')?.disabled, null, { timeout: 120000 });
  await page.waitForTimeout(500);
  mark('supervisor_answer');
  const badge = await page.evaluate(() => [...document.querySelectorAll('#control-chat-scroll .msg-assistant .engine-badge')].pop()?.innerText || '');
  const answer = await page.evaluate(() => [...document.querySelectorAll('#control-chat-scroll .msg-assistant .msg-bubble')].pop()?.innerText || '');
  console.log('Supervisor badge:', badge);
  console.log('Answer mentions LW-QC-001:', /LW[‑-]?QC[‑-]?001/i.test(answer), '| filename/version:', /v?2\.1/i.test(answer));
  // show the top of the answer, then the Box evidence card at the bottom of the chat
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator('#control-chat-scroll').evaluate((el) => { el.scrollTop = 0; });
  await page.waitForTimeout(2300);
  await page.locator('#control-chat-scroll').evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await page.waitForTimeout(2600);
  await hideOverlay(page);
  await caption(page, '03 · Evidence, not vibes', 'Box-verified source, file name and version travel with the answer. Every citation opens the evidence.');
  await page.waitForTimeout(1800);
  await page.locator('[data-action="control-tab"][data-tab="evidence"]').click();
  await page.waitForTimeout(1500);
  mark('evidence_tab');
  await page.waitForTimeout(2500);
  await page.locator('[data-action="control-tab"][data-tab="supervisor"]').click();
  await page.waitForTimeout(600);

  // ---------- actions ----------
  await hideOverlay(page);
  await caption(page, '04 · Safety in code', 'The learner acts. A deterministic engine decides what is allowed; the model can never release a result.');
  await page.waitForTimeout(1700);
  const clickAction = async (id, option = null, wait = 1300) => {
    const btn = page.locator(`[data-action="scenario-action"][data-action-id="${id}"]`);
    await btn.waitFor({ state: 'visible', timeout: 20000 });
    await btn.click();
    if (option) {
      await page.waitForSelector('.modal-root.open form[data-form="doc-option"]', { timeout: 15000 });
      await page.waitForTimeout(650);
      await page.locator(`.modal-root.open input[name="docOption"][value="${option}"]`).check();
      await page.waitForTimeout(450);
      await page.locator('.modal-root.open form[data-form="doc-option"] button[type="submit"]').click();
    }
    await page.waitForTimeout(wait);
  };
  await clickAction('inspect_qc', null, 1400);
  await clickAction('place_hold', null, 1400);
  await clickAction('notify_requester', null, 1400);
  await clickAction('inspect_analyzer', null, 1400);
  await clickAction('prepare_fresh_control', null, 1600);
  await clickAction('document_corrective_action', 'expired_open_vial_control', 1900);
  await clickAction('release_cbc', null, 1600);
  mark('release_done');
  await hideOverlay(page);
  await clickAction('complete_handover', null, 800);
  await page.waitForSelector('.modal-root.open .modal-title', { timeout: 25000 });
  await page.waitForTimeout(1500);
  mark('report_open');

  // ---------- report ----------
  await page.waitForTimeout(2600);
  const reportText = (await page.locator('.modal-root.open').innerText()).replace(/\s+/g, ' ');
  console.log('Report summary:', reportText.slice(0, 180));
  // scroll the report body to show the competency profile and SBAR, then archive
  await page.locator('.modal-root.open .modal-body').evaluate((el) => { el.scrollTop = Math.min(430, el.scrollHeight); }).catch(() => {});
  await page.waitForTimeout(1900);
  const archiveBtn = page.locator('.modal-root.open [data-action="archive-report"]').first();
  await archiveBtn.scrollIntoViewIfNeeded();
  await page.waitForTimeout(900);
  await archiveBtn.click();
  await page.waitForFunction(() => {
    const btns = [...document.querySelectorAll('.modal-root.open [data-action="archive-report"]')];
    return btns.some((b) => /Archived to Box/i.test(b.innerText || '')) || [...document.querySelectorAll('.toast')].some((x) => /Report archived to Box|archive failed|Box archive failed/i.test(x.innerText || ''));
  }, null, { timeout: 45000 }).catch(() => {});
  await page.waitForTimeout(1700);
  mark('archive_done');
  await page.screenshot({ path: path.resolve('docs/screenshots/11-report-archived.png') }).catch(() => {});
  await page.locator('.modal-root.open .modal-close').click();
  await page.waitForTimeout(700);

  // ---------- vault / connectors ----------
  await hideOverlay(page);
  await page.locator('#main-nav a[data-route="vault"]').click();
  await page.waitForSelector('.vault-file-list', { timeout: 30000 });
  await page.waitForTimeout(1300);
  mark('vault');
  await caption(page, '05 · Closed loop', 'The report was archived to Box through the same connector. The vault, connector health and every evidence row stay inspectable.');
  await page.waitForTimeout(4200);
  await hideOverlay(page);

  // ---------- end card ----------
  await endCard(page);
  await page.waitForTimeout(5000);
  mark('end_card_done');
} catch (err) {
  console.error('DEMO RECORDING ERROR:', err.message);
  events.push({ name: 'error', atMs: Date.now() - startedAt, error: err.message });
} finally {
  await sleep(500);
  await ctx.close();
  await browser.close();
}
const webms = fs.readdirSync(RAW_DIR).filter((f) => f.endsWith('.webm')).map((f) => ({ f, m: fs.statSync(path.join(RAW_DIR, f)).mtimeMs })).sort((a, b) => b.m - a.m);
if (webms.length) {
  fs.copyFileSync(path.join(RAW_DIR, webms[0].f), OUT_WEBM);
  console.log('Raw WebM copied to', OUT_WEBM);
} else console.error('No WebM recording found');
const record = { base: BASE, startedAt: new Date(startedAt).toISOString(), durationMs: Date.now() - startedAt, events, webm: path.relative(process.cwd(), OUT_WEBM).replace(/\\/g, '/'), learner: 'Adriel Joseph' };
fs.writeFileSync(TIMINGS, JSON.stringify(record, null, 2));
console.log('Recording duration (wall):', ((Date.now() - startedAt) / 1000).toFixed(1) + 's');
console.log('Events:', events.map((e) => `${e.name}@${e.atMs}ms`).join(' · '));
