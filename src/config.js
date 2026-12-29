import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ROOT = path.resolve(__dirname, '..');
export const PUBLIC_DIR = path.join(ROOT, 'public');
export const CONTENT_DIR = path.join(ROOT, 'content');
export const LIBRARY_DIR = path.join(CONTENT_DIR, 'library');
export const LOCAL_BOX_DIR = path.join(CONTENT_DIR, 'box');
export const SCENARIO_DIR = path.join(CONTENT_DIR, 'scenarios');
export const BENCHMARK_DIR = path.join(CONTENT_DIR, 'benchmark');
export const DATA_DIR = process.env.LABWATCH_DATA_DIR || path.join(ROOT, 'data');
export const DB_PATH = process.env.LABWATCH_DB || path.join(DATA_DIR, 'labwatch.sqlite');
export const PORT = Number(process.env.PORT || 8080);
export const HOST = process.env.HOST || '0.0.0.0';
export const APP_VERSION = '1.0.0';
export const BUILD_NAME = 'Hack-mas 2026';
export const BOX_FOLDER_NAME = process.env.LABWATCH_BOX_FOLDER || 'LabWatch Teaching Vault';
export const GATEWAY_LIST_URL = process.env.LABWATCH_GATEWAY_LIST || 'http://sprite.internal/v1/gateway/list';
export const SPRITE_GATEWAY_HOST = 'sprite.internal';
// Runtime model route. Every route is called as an OpenAI-compatible
// /chat/completions endpoint through a Fly.io Sprites connector. The provider
// credential stays in the Fly.io organization; no model API key is stored in
// the Sprite. Free-tier limits are harnessed with ordered fallbacks and an
// explicit offline grounded mode.
export const MODEL_ROUTES = [
  {
    id: 'groq-primary', provider: 'groq', connectorAccount: 'labwatch-groq', model: 'openai/gpt-oss-20b',
    label: 'Groq · OpenAI gpt-oss-20b', compact: true, extra: { reasoning_effort: 'low' },
  },
  {
    id: 'groq-fallback', provider: 'groq', connectorAccount: 'labwatch-groq', model: 'openai/gpt-oss-120b',
    label: 'Groq · OpenAI gpt-oss-120b', compact: false, extra: { reasoning_effort: 'low' },
  },
  {
    id: 'openrouter-fallback', provider: 'openrouter', connectorAccount: 'labwatch-openrouter',
    model: 'nvidia/nemotron-3.5-lightning:free', label: 'OpenRouter · NVIDIA Nemotron 3.5 Lightning (free)',
    compact: true, extra: {},
  },
];
export const MODEL = MODEL_ROUTES[0].model;
export const DAILY_MODEL_CALL_LIMIT = Number(process.env.LABWATCH_DAILY_MODEL_CALLS || 180);
export const PER_SESSION_CHAT_LIMIT = Number(process.env.LABWATCH_SESSION_CHAT_LIMIT || 24);
export const BOX_CACHE_TTL_MS = Number(process.env.LABWATCH_BOX_CACHE_TTL || 45_000);
export const MODEL_TIMEOUT_MS = Number(process.env.LABWATCH_MODEL_TIMEOUT_MS || 38_000);
export const IS_SPRITE = Boolean(process.env.SPRITES_APP || process.env.SPRITE_NAME || process.env.LABWATCH_RUNTIME === 'sprite');
export const DISCLAIMER = 'LabWatch is an educational training simulator using synthetic data. It is not a clinical device, does not provide patient-specific medical advice, and must not be used to operate real laboratory equipment or release real patient results. Qualified educator review is required before institutional use.';
