import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { loadConfig } from '../src/config.js';
import { createApp } from '../src/server.js';

export const silentLogger = { info() {}, warn() {}, error() {} };

export function makeConfig(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-agent-'));
  return loadConfig({
    DATA_DIR: dir,
    WHATSAPP_VERIFY_TOKEN: 'verify-me',
    WHATSAPP_APP_SECRET: 'app-secret',
    WHATSAPP_TOKEN: 'test-token',
    WHATSAPP_PHONE_NUMBER_ID: '1234',
    OWNER_WA_NUMBER: '923000000001',
    OWNER_NAME: 'Ibrahim Umer',
    ADMIN_TOKEN: 'admin-secret',
    GROQ_API_KEY: 'gsk-test',
    GEMINI_API_KEY: 'gem-test',
    AI_PROVIDER: 'groq',
    AI_FALLBACK_PROVIDER: 'gemini',
    DRY_RUN: 'false',
    TIMEZONE: 'Asia/Karachi',
    ...overrides,
  });
}

export function fakeAi(overrides = {}) {
  return {
    calls: [],
    async think(input) {
      this.calls.push(input);
      return {
        ok: true,
        provider: 'groq',
        model: 'fake-model',
        thought: 'routine chat',
        reply: 'han yaar theek he',
        needsOwner: false,
        reason: '',
        ...overrides,
      };
    },
  };
}

export function fakeWhatsApp() {
  return {
    sent: [],
    async sendText(to, body) {
      this.sent.push({ to, body });
      return { ok: true };
    },
    async markRead() {
      return { ok: true };
    },
  };
}

export function messagePayload({ from = '923001234567', name = 'Ali', id = 'wamid.TEST-1', text = 'kya kar rahe ho', type = 'text' } = {}) {
  const message = { from, id, timestamp: String(Math.floor(Date.now() / 1000)), type };
  if (type === 'text') message.text = { body: text };
  if (type === 'image') message.image = { id: 'media-1', mime_type: 'image/jpeg' };

  return {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'waba-id',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { display_phone_number: '920000000000', phone_number_id: '1234' },
              contacts: [{ profile: { name }, wa_id: from }],
              messages: [message],
            },
          },
        ],
      },
    ],
  };
}

export async function startApp({ config = makeConfig(), ai = fakeAi(), whatsapp = fakeWhatsApp() } = {}) {
  const app = createApp({ config, logger: silentLogger, deps: { ai, whatsapp } });
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;

  async function sendWebhook(payload, { signature, secret = config.whatsapp.appSecret, raw } = {}) {
    const body = raw ?? JSON.stringify(payload);
    const header = signature ?? `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`;
    const response = await fetch(`${base}/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-hub-signature-256': header },
      body,
    });
    await app.locals.drainPending();
    return response;
  }

  async function admin(pathname, options = {}) {
    const response = await fetch(`${base}${pathname}`, {
      ...options,
      headers: {
        'content-type': 'application/json',
        'x-admin-token': config.adminToken,
        ...(options.headers || {}),
      },
    });
    return { status: response.status, body: await response.json() };
  }

  return {
    app,
    server,
    base,
    config,
    ai,
    whatsapp,
    store: app.locals.store,
    rules: app.locals.rules,
    sendWebhook,
    admin,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
