import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));

/** Tiny .env loader: no dependency, does not override real env vars. */
export function loadDotEnv(file = path.join(ROOT, '.env')) {
  if (!fs.existsSync(file)) return;
  const text = fs.readFileSync(file, 'utf8');
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

export const digitsOnly = (value = '') => String(value).replace(/\D/g, '');

const asBool = (value, fallback = false) => {
  if (value === undefined || value === '') return fallback;
  return /^(1|true|yes|on)$/i.test(String(value).trim());
};

const asNumber = (value, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

const asList = (value = '') =>
  String(value)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

export function loadConfig(env = process.env) {
  const provider = (env.AI_PROVIDER || 'groq').toLowerCase();
  const fallback = (env.AI_FALLBACK_PROVIDER ?? 'gemini').toLowerCase();

  // Vercel sets VERCEL=1 for every function. SERVERLESS=true does the same on
  // any other function host. Nothing is written to disk in that mode.
  const serverless = asBool(env.VERCEL, false) || asBool(env.SERVERLESS, false);
  const storeMode = (env.STATE_STORE || '').toLowerCase();
  const durable = storeMode === 'file' ? true : storeMode === 'memory' ? false : !serverless;

  const config = {
    root: ROOT,
    serverless,
    durable,
    port: asNumber(env.PORT, 3000),
    dataDir: path.resolve(ROOT, env.DATA_DIR || 'data'),
    timezone: env.TIMEZONE || 'Asia/Karachi',
    dryRun: asBool(env.DRY_RUN, false),
    allowUnsignedWebhook: asBool(env.ALLOW_UNSIGNED_WEBHOOK, false),
    adminToken: env.ADMIN_TOKEN || '',
    whatsapp: {
      verifyToken: env.WHATSAPP_VERIFY_TOKEN || '',
      appSecret: env.WHATSAPP_APP_SECRET || '',
      accessToken: env.WHATSAPP_TOKEN || '',
      phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID || '',
      apiVersion: env.GRAPH_API_VERSION || 'v23.0',
      baseUrl: (env.GRAPH_BASE_URL || 'https://graph.facebook.com').replace(/\/+$/, ''),
    },
    owner: {
      name: env.OWNER_NAME || 'Ibrahim Umer',
      waNumber: digitsOnly(env.OWNER_WA_NUMBER),
    },
    importantContacts: asList(env.IMPORTANT_CONTACTS).map(digitsOnly),
    ai: {
      provider,
      fallback: fallback || null,
      // A serverless function has to finish the reply inside its time limit,
      // so the AI call gets at most 20 seconds there.
      timeoutMs: serverless
        ? Math.min(asNumber(env.AI_TIMEOUT_MS, 25000), 20000)
        : asNumber(env.AI_TIMEOUT_MS, 25000),
      maxOutputTokens: asNumber(env.AI_MAX_OUTPUT_TOKENS, 400),
      temperature: asNumber(env.AI_TEMPERATURE, 0.7),
      groq: {
        apiKey: env.GROQ_API_KEY || '',
        baseUrl: (env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1').replace(/\/+$/, ''),
        model: env.GROQ_MODEL || 'openai/gpt-oss-120b',
        reasoningEffort: env.GROQ_REASONING_EFFORT || '',
      },
      gemini: {
        apiKey: env.GEMINI_API_KEY || '',
        baseUrl: (env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, ''),
        model: env.GEMINI_MODEL || 'gemini-3.8-flash',
      },
    },
    reply: {
      holding: env.SAFE_HOLDING_REPLY || 'abhi thoda busy hun yaar, thodi der mein khud reply karta hun',
      maxChars: asNumber(env.REPLY_MAX_CHARS, 320),
      maxLines: asNumber(env.REPLY_MAX_LINES, 3),
    },
    digest: {
      intervalMinutes: asNumber(env.DIGEST_INTERVAL_MINUTES, 0),
      ownerWindowHours: asNumber(env.OWNER_WINDOW_HOURS, 24),
      instantAlerts: asBool(env.OWNER_INSTANT_ALERTS, true),
    },
  };

  config.problems = collectProblems(config);
  config.warnings = serverless && !durable ? [memoryWarning] : [];
  return config;
}

const memoryWarning =
  'Serverless mode: state is in memory only. Contact memory, rules and the pending digest reset when the function instance stops.';

/** Non-fatal list of things that will not work until they are set. */
function collectProblems(config) {
  const problems = [];
  if (!config.whatsapp.verifyToken) problems.push('WHATSAPP_VERIFY_TOKEN is empty.');
  if (!config.whatsapp.appSecret) problems.push('WHATSAPP_APP_SECRET is empty: webhook signature checks will fail.');
  if (!config.whatsapp.accessToken) problems.push('WHATSAPP_TOKEN is empty: replies cannot be sent.');
  if (!config.whatsapp.phoneNumberId) problems.push('WHATSAPP_PHONE_NUMBER_ID is empty: replies cannot be sent.');
  if (!config.owner.waNumber) problems.push('OWNER_WA_NUMBER is empty: no digest delivery.');
  if (!config.adminToken) problems.push('ADMIN_TOKEN is empty: /admin endpoints are disabled.');
  if (!config.ai.groq.apiKey) problems.push('GROQ_API_KEY is empty.');
  if (!config.ai.gemini.apiKey) problems.push('GEMINI_API_KEY is empty: no AI fallback.');
  return problems;
}
