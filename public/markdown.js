export function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function safeUrl(url) {
  const s = String(url || '').trim();
  if (/^https?:\/\//i.test(s)) return s;
  return '';
}

function inlineMd(text, options = {}) {
  let s = String(text ?? '');
  const codeStash = [];
  // Placeholders use a private-use sentinel unlikely to collide with normal text.
  s = s.replace(/`([^`]+)`/g, (_, code) => {
    const token = `\u0001CODE${codeStash.length}\u0001`;
    codeStash.push(`<code>${code}</code>`);
    return token;
  });
  s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (match, label, url) => {
    const href = safeUrl(url);
    if (!href) return label;
    return `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  });
  // Emphasis runs before citation replacement so a closing * immediately
  // followed by [S1] is still recognised as emphasis.
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/__([^_]+)__/g, '<strong>$1</strong>');
  s = s.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;\[\]]|$)/g, '$1<em>$2</em>');
  s = s.replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?:;\[\]]|$)/g, '$1<em>$2</em>');
  if (options.citations !== false) {
    // Normalise full-width citation brackets used by some models before rendering.
    s = s.replace(/[【［]\s*S(\d+)\s*[】］]/g, (_, n) => `[S${n}]`);
    s = s.replace(/\[S(\d+)\]/g, (_, n) => {
      const sid = `S${n}`;
      if (options.validSids && !options.validSids.has(sid)) return '';
      return `<button type="button" class="cite-btn" data-action="open-source" data-sid="${sid}" data-msg-id="${esc(options.msgId || '')}" title="Open evidence source ${sid}">${sid}</button>`;
    });
  }
  s = s.replace(/\u0001CODE(\d+)\u0001/g, (_, i) => codeStash[Number(i)] || '');
  return s;
}

function isTableSeparator(line) {
  return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(line);
}

function splitTableRow(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  return s.split('|').map((c) => c.trim());
}

/**
 * Render a safe subset of Markdown to HTML. All input is escaped first, so raw
 * HTML from the model, user, or documents can never execute. Supports headings,
 * paragraphs, bold/italic, inline code, fenced code, lists, blockquotes,
 * horizontal rules, links (http/https only), simple tables, and [S#] citations.
 */
export function mdToHtml(markdown, options = {}) {
  const raw = esc(String(markdown ?? '').replace(/\r\n?/g, '\n'));
  const lines = raw.split('\n');
  const out = [];
  let i = 0;

  const renderParagraph = (buf) => {
    if (!buf.length) return;
    out.push(`<p>${buf.map((l) => inlineMd(l.trim(), options)).join(' ')}</p>`);
  };

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) { i += 1; continue; }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const code = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) { code.push(lines[i]); i += 1; }
      i += 1;
      out.push(`<pre><code${lang ? ` class="lang-${esc(lang.replace(/[^a-zA-Z0-9_-]/g, ''))}"` : ''}>${code.join('\n')}</code></pre>`);
      continue;
    }

    // Heading
    const heading = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (heading) {
      const level = Math.min(4, heading[1].length);
      const tag = level <= 2 ? 'h3' : 'h4';
      out.push(`<${tag}>${inlineMd(heading[2], options)}</${tag}>`);
      i += 1;
      continue;
    }

    // Horizontal rule
    if (/^(---+|\*\*\*+)$/.test(trimmed)) { out.push('<hr>'); i += 1; continue; }

    // Table
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const head = splitTableRow(trimmed);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) { rows.push(splitTableRow(lines[i])); i += 1; }
      out.push('<table>');
      out.push(`<thead><tr>${head.map((h) => `<th>${inlineMd(h, options)}</th>`).join('')}</tr></thead>`);
      out.push('<tbody>');
      for (const row of rows) {
        const cells = head.map((_, idx) => row[idx] ?? '');
        out.push(`<tr>${cells.map((c) => `<td>${inlineMd(c, options)}</td>`).join('')}</tr>`);
      }
      out.push('</tbody></table>');
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('&gt;')) {
      const quote = [];
      while (i < lines.length && lines[i].trim().startsWith('&gt;')) {
        quote.push(lines[i].trim().replace(/^&gt;\s?/, ''));
        i += 1;
      }
      out.push(`<blockquote>${quote.map((q) => inlineMd(q, options)).join('<br>')}</blockquote>`);
      continue;
    }

    // Unordered list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, ''));
        i += 1;
      }
      out.push(`<ul>${items.map((it) => `<li>${inlineMd(it, options)}</li>`).join('')}</ul>`);
      continue;
    }

    // Ordered list
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+[.)]\s+/, ''));
        i += 1;
      }
      out.push(`<ol>${items.map((it) => `<li>${inlineMd(it, options)}</li>`).join('')}</ol>`);
      continue;
    }

    // Paragraph: collect consecutive plain lines.
    const buf = [];
    while (i < lines.length) {
      const t = lines[i].trim();
      if (!t) break;
      if (/^(#{1,4})\s+/.test(t) || t.startsWith('```') || /^(---+|\*\*\*+)$/.test(t) || t.startsWith('&gt;') || /^\s*[-*+]\s+/.test(lines[i]) || /^\s*\d+[.)]\s+/.test(lines[i])) break;
      if (t.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) break;
      buf.push(lines[i]);
      i += 1;
    }
    renderParagraph(buf);
  }
  return out.join('\n');
}

export function stripMd(markdown) {
  return String(markdown ?? '').replace(/[#*_`>\[\]()!-]/g, ' ').replace(/\s+/g, ' ').trim();
}
