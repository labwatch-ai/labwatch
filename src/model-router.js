import { MODEL_ROUTES, DAILY_MODEL_CALL_LIMIT, MODEL_TIMEOUT_MS } from './config.js';
import { auditModelCall, getUsageToday, incrementUsage } from './db.js';
import { log, round } from './util.js';

const USER_AGENT = 'LabWatch/1.0 (educational laboratory simulator; +https://labwatch-caqrw.sprites.app)';

function normalizeContent(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((part) => (typeof part === 'string' ? part : part?.text || '')).join('');
  }
  return content == null ? '' : String(content);
}

function normalizeToolCalls(toolCalls) {
  if (!Array.isArray(toolCalls)) return [];
  return toolCalls.filter(Boolean).map((tc, index) => {
    const fn = tc.function || tc;
    const raw = typeof fn.arguments === 'string' ? fn.arguments : JSON.stringify(fn.arguments ?? {});
    let args = {};
    try { args = raw ? JSON.parse(raw) : {}; } catch { args = { __parse_error: 'Tool arguments were not valid JSON', __raw: String(raw).slice(0, 500) }; }
    return {
      id: tc.id || `call_${index}_${Date.now()}`,
      type: 'function',
      name: fn.name || tc.name || 'unknown',
      arguments: args,
      rawArguments: raw,
    };
  });
}

export class ModelRouter {
  constructor({ connectorService, routes = MODEL_ROUTES, dailyLimit = DAILY_MODEL_CALL_LIMIT, timeoutMs = MODEL_TIMEOUT_MS, fetchImpl = globalThis.fetch } = {}) {
    this.connectorService = connectorService;
    this.routes = routes;
    this.dailyLimit = dailyLimit;
    this.timeoutMs = timeoutMs;
    this.fetch = fetchImpl;
    this.cooldowns = new Map();
  }

  _connections() {
    return this.connectorService.discover().then(async (data) => {
      const out = {};
      for (const route of this.routes) {
        const conn = this.connectorService.constructor.findNamedConnection(data, route.connectorAccount)
          || (route.provider !== 'custom_api' ? this.connectorService.constructor.findConnection(data, route.provider) : null);
        if (conn) {
          out[route.connectorAccount] = this.connectorService.normalizeConnection(conn, route.connectorAccount);
        }
      }
      return out;
    });
  }

  async status({ force = false } = {}) {
    const usage = getUsageToday();
    const out = {
      checkedAt: new Date().toISOString(), usage,
      dailyLimit: this.dailyLimit, remainingCalls: Math.max(0, this.dailyLimit - usage.calls),
      connected: false, gatewayReachable: false, gatewayError: null,
      activeRoute: null, routes: this.routes.map((r) => ({
        id: r.id, label: r.label, model: r.model, provider: r.provider, connectorAccount: r.connectorAccount,
        available: false, cooldownUntil: null, compact: Boolean(r.compact),
      })),
      detail: 'No model connector reachable. The supervisor will use deterministic retrieval and label offline grounded answers.',
    };
    let connections;
    try {
      connections = await this._connections();
    } catch (err) {
      out.gatewayError = err.message;
      return out;
    }
    out.gatewayReachable = true;
    const now = Date.now();
    for (const r of out.routes) {
      const conn = connections[r.connectorAccount];
      r.available = Boolean(conn);
      const until = this.cooldowns.get(r.id);
      if (until && until > now) r.cooldownUntil = new Date(until).toISOString();
    }
    const firstAvailable = out.routes.find((r) => r.available && !r.cooldownUntil);
    if (firstAvailable) {
      out.connected = true;
      out.activeRoute = firstAvailable;
      const primary = this.routes.find((r) => r.id === firstAvailable.id);
      out.detail = `Calls route through the Fly.io Sprites connector gateway. Primary: ${primary.label}. The provider key stays off the Sprite.`;
      if (usage.calls >= this.dailyLimit) {
        out.detail += ' Daily model call budget is exhausted; offline grounded mode will be used until UTC midnight.';
      }
    } else if (out.routes.some((r) => r.available)) {
      out.detail = 'Model connectors exist but all are cooling down after provider rate limits. Offline grounded mode will be used temporarily.';
    }
    return out;
  }

  async complete({ messages, tools = [], toolChoice = 'auto', maxTokens = 950, sessionId = null, purpose = 'chat', allowTools = true }) {
    const usage = getUsageToday();
    if (usage.calls >= this.dailyLimit) {
      return { ok: false, code: 'budget_limit', error: `Daily model call budget reached (${this.dailyLimit} calls). Using offline grounded mode to prevent overage.` };
    }
    let connections;
    try { connections = await this._connections(); } catch (err) {
      return { ok: false, code: 'gateway_unavailable', error: err.message };
    }
    const attempts = [];
    for (const route of this.routes) {
      const conn = connections[route.connectorAccount];
      if (!conn?.gatewayBaseUrl) continue;
      const cooldownUntil = this.cooldowns.get(route.id);
      if (cooldownUntil && cooldownUntil > Date.now()) {
        attempts.push({ route: route.id, skipped: 'cooldown', until: new Date(cooldownUntil).toISOString() });
        continue;
      }
      const url = `${conn.gatewayBaseUrl.replace(/\/$/, '')}/chat/completions`;
      const payload = {
        model: route.model,
        messages,
        max_tokens: maxTokens,
        temperature: 0.2,
        ...(route.extra || {}),
      };
      if (allowTools && tools.length) {
        payload.tools = tools;
        payload.tool_choice = toolChoice || 'auto';
      }
      const started = Date.now();
      let res;
      let text = '';
      try {
        res = await this.fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json', 'Accept': 'application/json',
            'User-Agent': USER_AGENT, 'X-Title': 'LabWatch Educational Supervisor',
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        text = await res.text();
      } catch (err) {
        const latencyMs = Date.now() - started;
        incrementUsage({ calls: 1, failures: 1 });
        auditModelCall({ sessionId, provider: route.id, model: route.model, ok: false, latencyMs, toolCalls: 0, error: `${err.name}: ${err.message}` });
        this.cooldowns.set(route.id, Date.now() + 45_000);
        attempts.push({ route: route.id, error: `${err.name}: ${err.message}`, latencyMs });
        continue;
      }
      const latencyMs = Date.now() - started;
      if (!res.ok) {
        let message = text.slice(0, 500);
        try { const j = JSON.parse(text); message = j.error?.message || j.message || message; } catch { /* keep */ }
        const isRate = res.status === 429 || /rate.?limit|quota|too many requests/i.test(message);
        const isAuth = res.status === 401 || res.status === 403;
        const cooldownMs = isRate ? 90_000 : isAuth ? 10 * 60_000 : 20_000;
        this.cooldowns.set(route.id, Date.now() + cooldownMs);
        incrementUsage({ calls: 1, failures: 1 });
        auditModelCall({ sessionId, provider: route.id, model: route.model, ok: false, latencyMs, error: `HTTP ${res.status}: ${message}` });
        attempts.push({ route: route.id, status: res.status, error: message, cooldownMs });
        log('error', 'model_route_failed', { route: route.id, status: res.status, message: message.slice(0, 200) });
        continue;
      }
      let data;
      try { data = JSON.parse(text); } catch {
        incrementUsage({ calls: 1, failures: 1 });
        auditModelCall({ sessionId, provider: route.id, model: route.model, ok: false, latencyMs, error: 'Malformed JSON from model endpoint' });
        this.cooldowns.set(route.id, Date.now() + 20_000);
        attempts.push({ route: route.id, error: 'malformed JSON' });
        continue;
      }
      const choice = data.choices?.[0];
      const msg = choice?.message || {};
      const content = normalizeContent(msg.content);
      const toolCalls = normalizeToolCalls(msg.tool_calls);
      if (!content && !toolCalls.length) {
        incrementUsage({ calls: 1, failures: 1 });
        auditModelCall({ sessionId, provider: route.id, model: route.model, ok: false, latencyMs, error: 'Empty model response (no content or tool calls)' });
        attempts.push({ route: route.id, error: 'empty response' });
        continue;
      }
      const usageMeta = data.usage || {};
      const inputTokens = Number(usageMeta.prompt_tokens ?? usageMeta.input_tokens ?? 0) || 0;
      const outputTokens = Number(usageMeta.completion_tokens ?? usageMeta.output_tokens ?? 0) || 0;
      incrementUsage({ calls: 1, failures: 0, inputTokens, outputTokens });
      auditModelCall({ sessionId, provider: route.id, model: route.model, ok: true, latencyMs, inputTokens, outputTokens, toolCalls: toolCalls.length });
      return {
        ok: true, route: { id: route.id, label: route.label, model: route.model, provider: route.provider, connectorAccount: route.connectorAccount },
        message: { role: 'assistant', content, tool_calls: toolCalls },
        usage: { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens }, finishReason: choice?.finish_reason || null,
        latencyMs, attempts,
      };
    }
    return {
      ok: false, code: attempts.length ? 'all_routes_failed' : 'no_model_connector',
      error: attempts.length ? 'All configured model routes were unavailable or rate-limited.' : 'No model connector is connected to this Sprite.',
      attempts,
    };
  }
}
