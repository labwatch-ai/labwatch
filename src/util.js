import crypto from 'node:crypto';

export function nowIso() {
  return new Date().toISOString();
}

export function uid(prefix = 's') {
  return `${prefix}_${crypto.randomBytes(10).toString('hex')}`;
}

export function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

export function round(n, digits = 2) {
  const f = 10 ** digits;
  return Math.round((Number(n) + Number.EPSILON) * f) / f;
}

export function normSpace(s) {
  return String(s ?? '').replace(/\s+/g, ' ').trim();
}

export function truncate(s, n = 240) {
  const str = String(s ?? '');
  if (str.length <= n) return str;
  return `${str.slice(0, Math.max(0, n - 1)).trimEnd()}…`;
}

export function escapeHtml(s) {
  return String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function safeJsonParse(s, fallback = null) {
  try {
    return JSON.parse(s);
  } catch {
    return fallback;
  }
}

export function parseCookies() {
  return {};
}

export async function readJsonBody(req, limitBytes = 1_000_000) {
  return await new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limitBytes) {
        reject(Object.assign(new Error('Request body too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      const raw = Buffer.concat(chunks).toString('utf8');
      try {
        const obj = JSON.parse(raw);
        if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) {
          return reject(Object.assign(new Error('JSON object expected'), { status: 400 }));
        }
        resolve(obj);
      } catch {
        reject(Object.assign(new Error('Invalid JSON body'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

export function sendJson(res, status, body, extraHeaders = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(payload);
}

export function sendText(res, status, text, type = 'text/plain; charset=utf-8', extraHeaders = {}) {
  const payload = Buffer.from(text, 'utf8');
  res.writeHead(status, {
    'Content-Type': type,
    'Content-Length': payload.length,
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(payload);
}

export function slugify(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'item';
}

export function safeFilename(s) {
  return String(s ?? 'file').replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+/, '').slice(0, 100) || 'file';
}

// Tiny, dependency-free logger with consistent structured fields.
export function log(level, msg, fields = {}) {
  const entry = { ts: nowIso(), level, msg, ...fields };
  const line = JSON.stringify(entry);
  if (level === 'error') console.error(line);
  else console.log(line);
}

export function average(nums) {
  const xs = nums.filter((n) => Number.isFinite(n));
  if (!xs.length) return 0;
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

export function stddev(nums) {
  const xs = nums.filter((n) => Number.isFinite(n));
  if (xs.length < 2) return 0;
  const m = average(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1));
}

export function formatDuration(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}m ${String(r).padStart(2, '0')}s`;
}

export function countWords(text) {
  return String(text ?? '').trim().split(/\s+/).filter(Boolean).length;
}
