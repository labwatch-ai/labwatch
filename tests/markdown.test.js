import test from 'node:test';
import assert from 'node:assert/strict';
import { esc, mdToHtml, stripMd } from '../public/markdown.js';

test('markdown renderer escapes raw HTML and unsafe links', () => {
  const html = mdToHtml('<img src=x onerror=alert(1)> **safe**');
  assert.ok(!html.includes('<img'));
  assert.ok(html.includes('&lt;img'));
  assert.ok(html.includes('<strong>safe</strong>'));
  const link = mdToHtml('[click](javascript:alert(1))');
  assert.ok(!link.includes('href="javascript:'));
  assert.ok(link.includes('click'));
  const okLink = mdToHtml('[Fly](https://fly.io)');
  assert.match(okLink, /href="https:\/\/fly\.io"/);
  assert.match(okLink, /rel="noopener noreferrer"/);
  assert.equal(esc('<b>&"\''), '&lt;b&gt;&amp;&quot;&#39;');
});

test('citations render as buttons and invalid source ids are removed', () => {
  const html = mdToHtml('A claim [S1] and a fake [S9].', { validSids: new Set(['S1']), msgId: 'm1' });
  assert.match(html, /data-action="open-source" data-sid="S1" data-msg-id="m1"/);
  assert.ok(!html.includes('S9'));
  assert.match(html, />S1<\/button>/);
  const fullWidth = mdToHtml('Full width 【S2】 citation.', { validSids: new Set(['S2']) });
  assert.match(fullWidth, /data-sid="S2"/);
  assert.ok(!fullWidth.includes('【'));
});

test('emphasis before a citation renders correctly and key-point italics do not leak asterisks', () => {
  const html = mdToHtml('**Key point** — *A 1-3s rejection is a stop-and-verify signal; repeating without fixing the cause does not establish a valid run* [S1].', { validSids: new Set(['S1']) });
  assert.match(html, /<strong>Key point<\/strong>/);
  assert.match(html, /<em>A 1-3s rejection is a stop-and-verify signal; repeating without fixing the cause does not establish a valid run<\/em>/);
  assert.match(html, /data-sid="S1"/);
  assert.ok(!html.includes('*A 1-3s'));
  assert.ok(!html.includes('run*'));
});

test('lists, tables and headings render safely', () => {
  const md = '## Heading\n\n1. First\n2. Second\n\n- Bullet one\n- Bullet two\n\n| Analyte | Value |\n|---|---|\n| WBC | 13.8 |\n';
  const html = mdToHtml(md);
  assert.match(html, /<h3>Heading<\/h3>/);
  assert.match(html, /<ol><li>First<\/li><li>Second<\/li><\/ol>/);
  assert.match(html, /<ul><li>Bullet one<\/li><li>Bullet two<\/li><\/ul>/);
  assert.match(html, /<table>/);
  assert.match(html, /<th>Analyte<\/th>/);
  assert.match(html, /<td>13\.8<\/td>/);
  assert.equal(stripMd('## **Hello** _world_ [S1]'), 'Hello world S1');
});
