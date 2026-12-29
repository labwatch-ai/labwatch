import fs from 'node:fs';
import path from 'node:path';
import { BOX_FOLDER_NAME, BOX_CACHE_TTL_MS, GATEWAY_LIST_URL, LOCAL_BOX_DIR } from './config.js';
import { log, nowIso, safeFilename } from './util.js';
import { rankBoxFiles, checksum } from './retrieval.js';

export class ConnectorError extends Error {
  constructor(message, { status = 502, code = 'connector_error' } = {}) {
    super(message);
    this.name = 'ConnectorError';
    this.status = status;
    this.code = code;
  }
}

export function parseFrontmatter(text) {
  const meta = {};
  const match = /^---\s*\n([\s\S]*?)\n---\s*\n?/.exec(String(text || ''));
  if (!match) return meta;
  for (const line of match[1].split(/\r?\n/)) {
    const m = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line.trim());
    if (!m) continue;
    meta[m[1]] = m[2].replace(/^["']|["']$/g, '').trim();
  }
  return meta;
}

function localVaultFiles(localDir = LOCAL_BOX_DIR) {
  if (!fs.existsSync(localDir)) return [];
  const names = fs.readdirSync(localDir).filter((f) => /\.(md|txt|csv|json)$/i.test(f) && !f.startsWith('.')).sort();
  return names.map((name) => {
    const full = path.join(localDir, name);
    const text = fs.readFileSync(full, 'utf8');
    const meta = parseFrontmatter(text);
    const stat = fs.statSync(full);
    return {
      id: `local:${name}`,
      name,
      size: stat.size,
      modifiedAt: stat.mtime.toISOString(),
      text,
      tags: [meta.document_id, meta.document_type, meta.title].filter(Boolean).join(' '),
      version: meta.version || (/(?:^|_)v(\d+(?:\.\d+)*)/i.exec(name)?.[1] ?? '1.0'),
      code: meta.document_id || name.split('_')[0],
      title: meta.title || name,
      sha: checksum(text),
      source: 'local-mirror',
    };
  });
}

function matchCode(file, code) {
  if (!code) return true;
  const c = String(code).toLowerCase();
  return String(file.code || '').toLowerCase() === c || String(file.name || '').toLowerCase().includes(c);
}

function summarizeFile(file) {
  const meta = parseFrontmatter(file.text || '');
  return {
    id: file.id, name: file.name, code: file.code || meta.document_id || '', title: meta.title || file.title || file.name,
    version: file.version || meta.version || '1', size: file.size || 0,
    modifiedAt: file.modifiedAt || '', sha: file.sha || checksum(file.text || ''),
    source: file.source || 'box',
  };
}

export class BoxService {
  constructor({
    gatewayListUrl = GATEWAY_LIST_URL,
    folderName = BOX_FOLDER_NAME,
    localDir = LOCAL_BOX_DIR,
    fetchImpl = globalThis.fetch,
    cacheTtlMs = BOX_CACHE_TTL_MS,
    inSprite = null,
  } = {}) {
    this.gatewayListUrl = gatewayListUrl;
    this.folderName = folderName;
    this.localDir = localDir;
    this.fetch = fetchImpl;
    this.cacheTtlMs = cacheTtlMs;
    this._discovery = null;
    this._discoveryAt = 0;
    this._discoveryError = null;
    this._vaultCache = new Map();
    this._folderCache = new Map();
    this.inSprite = inSprite ?? Boolean(process.env.SPRITES_APP || process.env.SPRITE_NAME || process.env.LABWATCH_RUNTIME === 'sprite');
  }

  async discover({ force = false } = {}) {
    const now = Date.now();
    if (!force && this._discovery && now - this._discoveryAt < 10_000) return this._discovery;
    if (!force && this._discoveryError && now - this._discoveryAt < 5_000) throw this._discoveryError;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 3_000);
      const res = await this.fetch(this.gatewayListUrl, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`gateway list returned HTTP ${res.status}`);
      const data = await res.json();
      if (!data || !Array.isArray(data.connections)) throw new Error('unexpected gateway list response');
      this._discovery = data;
      this._discoveryAt = now;
      this._discoveryError = null;
      this.inSprite = true;
      return data;
    } catch (err) {
      this._discoveryError = new ConnectorError(
        this.inSprite
          ? `Sprites connector gateway unavailable: ${err.message}`
          : 'Sprites connector gateway is only reachable from inside a Fly.io Sprite. This runtime is using the bundled local teaching vault, not Box.',
        { code: 'gateway_unavailable' },
      );
      this._discoveryAt = now;
      if (force) throw this._discoveryError;
      throw this._discoveryError;
    }
  }

  static findConnection(data, provider) {
    const list = Array.isArray(data?.connections) ? data.connections : [];
    const wanted = String(provider).toLowerCase();
    return list.find((c) => {
      const p = c.provider || c.connector?.provider || c.connector?.name || '';
      return String(p).toLowerCase() === wanted;
    }) || null;
  }

  normalizeConnection(c, provider) {
    if (!c) return null;
    const gateway = c.gateway_base_url || c.gatewayBaseUrl || c.gateway_url || c.connector?.gateway_base_url;
    return {
      provider,
      connectionId: c.connection_id || c.id || c.connectionId || c.connector?.connection_id || '',
      displayName: c.display_name || c.name || c.connector?.display_name || provider,
      gatewayBaseUrl: gateway ? String(gateway).replace(/\/$/, '') : '',
      rawKeys: Object.keys(c).slice(0, 20),
    };
  }

  async getConnection(provider, { force = false } = {}) {
    const data = await this.discover({ force });
    const c = BoxService.findConnection(data, provider);
    if (!c) return null;
    const normalized = this.normalizeConnection(c, provider);
    if (!normalized.gatewayBaseUrl) {
      throw new ConnectorError(`The ${provider} connection is present but has no gateway_base_url.`, { code: 'no_gateway_url' });
    }
    return normalized;
  }

  async status({ force = false } = {}) {
    const result = {
      checkedAt: nowIso(),
      inSprite: this.inSprite,
      gatewayReachable: false,
      gatewayError: null,
      connectors: {},
      box: { connected: false, label: 'Box connector unavailable' },
    };
    let data;
    try {
      data = await this.discover({ force });
      result.gatewayReachable = true;
    } catch (err) {
      result.gatewayError = err.message;
      result.box.detail = 'Not connected to Box in this runtime. Local teaching vault preview only.';
      return result;
    }
    const boxConn = BoxService.findConnection(data, 'box');
    result.connectors.box = boxConn ? this.normalizeConnection(boxConn, 'box') : null;
    if (result.connectors.box) {
      result.box = {
        connected: true, label: 'Box connector connected',
        provider: 'box', connectionId: result.connectors.box.connectionId,
        gatewayBaseUrl: result.connectors.box.gatewayBaseUrl,
        detail: 'Calls route through the Fly.io Sprites gateway. No Box credential is present in this Sprite.',
      };
    } else {
      result.box.detail = 'No active Box connection. The app is using the bundled local teaching vault for resilience; evidence is labeled Local mirror, not Box.';
    }
    return result;
  }

  static findNamedConnection(data, connectorAccount) {
    const list = Array.isArray(data?.connections) ? data.connections : [];
    const wanted = String(connectorAccount || '').toLowerCase();
    return list.find((c) =>
      String(c.provider_account_name || c.provider_account_id || '').toLowerCase() === wanted
      || String(c.display_name || c.connector?.display_name || '').toLowerCase() === wanted,
    ) || null;
  }

  async _boxGet(connection, apiPath, { raw = false, timeoutMs = 20_000 } = {}) {
    const url = `${connection.gatewayBaseUrl}${apiPath}`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let res;
    try {
      res = await this.fetch(url, { headers: { Accept: raw ? '*/*' : 'application/json' }, signal: ctrl.signal });
    } catch (err) {
      clearTimeout(timer);
      throw new ConnectorError(`Box gateway request failed: ${err.name === 'AbortError' ? 'timeout' : err.message}`, { code: 'box_unreachable' });
    }
    clearTimeout(timer);
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new ConnectorError(`Box connector returned HTTP ${res.status}${text ? `: ${text.slice(0, 300)}` : ''}`, { status: res.status, code: 'box_http_error' });
    }
    return raw ? Buffer.from(await res.arrayBuffer()).toString('utf8') : await res.json();
  }

  async _boxSend(connection, apiPath, { method = 'POST', json = null, form = null } = {}) {
    const url = `${connection.gatewayBaseUrl}${apiPath}`;
    const init = { method, headers: {}, signal: AbortSignal.timeout(25_000) };
    if (json !== null) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(json);
    } else if (form !== null) {
      init.body = form;
    }
    let res;
    try {
      res = await this.fetch(url, init);
    } catch (err) {
      throw new ConnectorError(`Box gateway write failed: ${err.message}`, { code: 'box_unreachable' });
    }
    const text = await res.text().catch(() => '');
    if (!res.ok) throw new ConnectorError(`Box connector returned HTTP ${res.status}${text ? `: ${text.slice(0, 400)}` : ''}`, { status: res.status, code: 'box_http_error' });
    try { return text ? JSON.parse(text) : {}; } catch { return { raw: text }; }
  }

  async _ensureFolder(connection, { create = true } = {}) {
    const cacheKey = connection.connectionId || connection.gatewayBaseUrl;
    const cached = this._folderCache.get(cacheKey);
    const now = Date.now();
    if (cached && now - cached.at < this.cacheTtlMs) return cached.folder;
    const root = await this._boxGet(connection, '/2.0/folders/0/items?limit=100&fields=id,name,type');
    let folder = (root.entries || []).find((e) => e.type === 'folder' && e.name === this.folderName);
    if (!folder && create) {
      const created = await this._boxSend(connection, '/2.0/folders', { json: { name: this.folderName, parent: { id: '0' } } });
      folder = { id: created.id, name: created.name || this.folderName, type: 'folder' };
    }
    if (!folder) return null;
    this._folderCache.set(cacheKey, { at: now, folder });
    return folder;
  }

  async _listBoxFiles(connection, { refresh = false, requireFolder = false } = {}) {
    const cacheKey = connection.connectionId || connection.gatewayBaseUrl;
    const cached = this._vaultCache.get(cacheKey);
    if (!refresh && cached && Date.now() - cached.at < this.cacheTtlMs) return cached.files;
    const folder = await this._ensureFolder(connection, { create: false });
    if (!folder) {
      if (requireFolder) throw new ConnectorError('Box vault folder not found. Run scripts/seed-box.js to create and populate it.', { status: 404, code: 'vault_missing' });
      return [];
    }
    const data = await this._boxGet(connection, `/2.0/folders/${encodeURIComponent(folder.id)}/items?limit=100&fields=id,name,type,size,modified_at,file_version,sha1`);
    const entries = (data.entries || []).filter((e) => e.type === 'file');
    const files = [];
    for (const entry of entries) {
      if (!/\.(md|txt|csv|json)$/i.test(entry.name)) continue;
      try {
        const text = await this._boxGet(connection, `/2.0/files/${encodeURIComponent(entry.id)}/content`, { raw: true });
        const meta = parseFrontmatter(text);
        const version = meta.version || entry.file_version?.id || entry.file_version?.type || '1';
        files.push({
          id: entry.id, name: entry.name, code: meta.document_id || entry.name.split('_')[0],
          title: meta.title || entry.name, version, size: entry.size || text.length,
          modifiedAt: entry.modified_at || entry.modifiedAt || '', text,
          tags: [meta.document_id, meta.document_type, meta.title].filter(Boolean).join(' '),
          sha: checksum(text), source: 'box',
        });
      } catch (err) {
        log('error', 'box_file_download_failed', { name: entry.name, error: err.message });
      }
    }
    this._vaultCache.set(cacheKey, { at: Date.now(), files });
    return files;
  }

  async listVault({ refresh = false } = {}) {
    let connection = null;
    try {
      connection = await this.getConnection('box');
    } catch (err) {
      return { source: 'local-mirror', connected: false, error: err.message, files: localVaultFiles(this.localDir).map(summarizeFile) };
    }
    if (!connection) {
      return {
        source: 'local-mirror', connected: false,
        error: 'No Box connector is configured for this Sprite. Showing the bundled local teaching mirror.',
        files: localVaultFiles(this.localDir).map(summarizeFile),
      };
    }
    try {
      const files = await this._listBoxFiles(connection, { refresh });
      return {
        source: 'box', connected: true, folderName: this.folderName,
        files: files.map(summarizeFile),
      };
    } catch (err) {
      return {
        source: 'local-mirror', connected: false, error: `Box connector error: ${err.message}`,
        files: localVaultFiles(this.localDir).map(summarizeFile),
      };
    }
  }

  async _readAll({ refresh = false } = {}) {
    let connection = null;
    try { connection = await this.getConnection('box'); } catch { /* fall through to local */ }
    if (connection) {
      try {
        const files = await this._listBoxFiles(connection, { refresh });
        return { backend: 'box', connected: true, files, connection };
      } catch (err) {
        log('error', 'box_vault_read_failed', { error: err.message });
        return { backend: 'local-mirror', connected: false, files: localVaultFiles(this.localDir), error: err.message, connection };
      }
    }
    return { backend: 'local-mirror', connected: false, files: localVaultFiles(this.localDir), error: 'Box connector not configured for this Sprite.' };
  }

  async search(query, { topK = 4, refresh = false } = {}) {
    const { backend, files, error } = await this._readAll({ refresh });
    if (!files.length) return { backend, results: [], error: error || 'The teaching vault is empty.' };
    const ranked = rankBoxFiles(files, query, topK);
    return {
      backend,
      connected: backend === 'box',
      error: backend === 'local-mirror' ? (error || 'Using the bundled local teaching mirror, not Box.') : null,
      results: ranked.map((r) => ({
        fileId: r.fileId, filename: r.filename, code: files.find((f) => f.id === r.fileId)?.code || '',
        version: r.version, modifiedAt: r.modifiedAt, score: r.score, snippet: r.snippet,
        backend, verified: backend === 'box',
      })),
    };
  }

  async getDocument({ fileId = null, code = null, filename = null, refresh = false } = {}) {
    const { backend, files, error, connected } = await this._readAll({ refresh });
    if (!files.length) throw new ConnectorError(error || 'The teaching vault is empty.', { status: 404 });
    let file = null;
    if (fileId) file = files.find((f) => f.id === fileId) || null;
    if (!file && code) file = files.find((f) => matchCode(f, code)) || null;
    if (!file && filename) file = files.find((f) => f.name.toLowerCase() === String(filename).toLowerCase()) || files.find((f) => f.name.toLowerCase().includes(String(filename).toLowerCase())) || null;
    if (!file) throw new ConnectorError(`Document not found in the teaching vault${code ? ` (${code})` : ''}.`, { status: 404 });
    return {
      ok: true, backend, connected: Boolean(connected), ref: file.code || file.name.split('_')[0] || file.name,
      filename: file.name, fileId: file.id, version: file.version, modifiedAt: file.modifiedAt,
      text: file.text, sha: file.sha, verified: backend === 'box',
      warning: backend === 'box' ? null : 'Box connector unavailable; this is a bundled local teaching copy, not Box evidence.',
    };
  }

  async retrieveProcedure({ query, requiredCode }, { refresh = false } = {}) {
    try {
      const search = await this.search(query, { topK: 6, refresh });
      let doc = null;
      if (requiredCode) {
        try {
          doc = await this.getDocument({ code: requiredCode, refresh });
        } catch { doc = null; }
      }
      if (!doc) {
        const hit = search.results[0];
        if (hit) doc = await this.getDocument({ fileId: hit.fileId, refresh });
      }
      if (!doc) return { ok: false, error: search.error || 'No matching procedure found in the teaching vault.' };
      return {
        ok: true, backend: doc.backend, ref: doc.ref, filename: doc.filename, fileId: doc.fileId,
        version: doc.version, text: doc.text, verified: doc.backend === 'box', warning: doc.warning,
      };
    } catch (err) {
      return { ok: false, error: err.message, code: err.code || 'retrieval_failed' };
    }
  }

  async ensureVault() {
    const connection = await this.getConnection('box', { force: true });
    if (!connection) throw new ConnectorError('Box connector is not connected to this Sprite. Connect Box in the Fly.io dashboard first.', { status: 400, code: 'box_not_connected' });
    return { connection, folder: await this._ensureFolder(connection, { create: true }) };
  }

  async uploadFile(connection, folderId, filename, content, { existingFileId = null } = {}) {
    const form = new FormData();
    // The Sprites Box gateway expects attributes before the file part.
    form.append('attributes', JSON.stringify(existingFileId ? { name: filename } : { name: filename, parent: { id: folderId } }));
    form.append('file', new Blob([content], { type: 'text/markdown; charset=utf-8' }), filename);
    const path = existingFileId ? `/upload/files/${encodeURIComponent(existingFileId)}/content` : '/upload/files/content';
    const data = await this._boxSend(connection, path, { method: 'POST', form });
    return data;
  }

  async seedVault({ refresh = true, dryRun = false } = {}) {
    const { connection, folder } = await this.ensureVault();
    const localFiles = localVaultFiles(this.localDir);
    let existing = [];
    if (refresh) {
      try {
        const data = await this._boxGet(connection, `/2.0/folders/${encodeURIComponent(folder.id)}/items?limit=100&fields=id,name,type,size,sha1,file_version`);
        existing = (data.entries || []).filter((e) => e.type === 'file');
      } catch { existing = []; }
    }
    const results = [];
    for (const lf of localFiles) {
      const found = existing.find((e) => e.name === lf.name);
      if (dryRun) {
        results.push({ name: lf.name, action: found ? 'would_check_or_update' : 'would_upload', localSha: lf.sha });
        continue;
      }
      if (!found) {
        const uploaded = await this.uploadFile(connection, folder.id, lf.name, lf.text);
        results.push({ name: lf.name, action: 'uploaded', id: uploaded.id || uploaded.entries?.[0]?.id || '' });
      } else {
        const remoteText = await this._boxGet(connection, `/2.0/files/${encodeURIComponent(found.id)}/content`, { raw: true });
        if (checksum(remoteText) === lf.sha) {
          results.push({ name: lf.name, action: 'unchanged', id: found.id });
        } else {
          const uploaded = await this.uploadFile(connection, folder.id, lf.name, lf.text, { existingFileId: found.id });
          results.push({ name: lf.name, action: 'new_version_uploaded', id: found.id, versionId: uploaded.id || uploaded.entries?.[0]?.id || '' });
        }
      }
    }
    this._vaultCache.clear();
    return {
      folderId: folder.id, folderName: folder.name, backend: 'box', runtime: this.inSprite,
      filesSeeded: results.length, results, note: 'All documents are original fictional LabWatch teaching materials.',
    };
  }

  async archiveReport({ sessionId, learnerName = '', scenarioTitle = '', markdown }) {
    const connection = await this.getConnection('box', { force: true });
    if (!connection) throw new ConnectorError('Box connector is unavailable; the report was not archived.', { status: 503, code: 'box_unavailable' });
    const parent = await this._ensureFolder(connection, { create: true });
    const root = await this._boxGet(connection, `/2.0/folders/${encodeURIComponent(parent.id)}/items?limit=100&fields=id,name,type`);
    let reportsFolder = (root.entries || []).find((e) => e.type === 'folder' && e.name === 'Shift Reports — Synthetic');
    if (!reportsFolder) {
      reportsFolder = await this._boxSend(connection, '/2.0/folders', { json: { name: 'Shift Reports — Synthetic', parent: { id: parent.id } } });
    }
    const name = `Shift_Report_${safeFilename(scenarioTitle)}_${safeFilename(learnerName || 'learner')}_${sessionId.slice(-8)}.md`;
    const uploaded = await this.uploadFile(connection, reportsFolder.id, name, markdown);
    return { ok: true, folderId: reportsFolder.id, folderName: reportsFolder.name, filename: name, fileId: uploaded.id || uploaded.entries?.[0]?.id || '' };
  }
}

export function localVaultList(localDir = LOCAL_BOX_DIR) {
  return localVaultFiles(localDir).map(summarizeFile);
}
