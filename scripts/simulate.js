/**
 * Local dry run, no WhatsApp and no AI key needed.
 * Usage: npm run simulate -- 923001234567 "yaar kal milte hain?"
 *
 * Starts the app in DRY_RUN with an in-memory outbox, posts one signed webhook
 * request, prints the reply and the digest.
 */
import crypto from 'node:crypto';
import { loadConfig } from '../src/config.js';
import { createApp } from '../src/server.js';
import { buildDigest } from '../src/digest.js';

const [waId = '923001234567', text = 'yaar kal milte hain?'] = process.argv.slice(2);

const config = loadConfig({
  ...process.env,
  DRY_RUN: 'true',
  DATA_DIR: process.env.DATA_DIR || `data/simulate-${Date.now()}`,
  WHATSAPP_APP_SECRET: process.env.WHATSAPP_APP_SECRET || 'simulate-secret',
  WHATSAPP_VERIFY_TOKEN: process.env.WHATSAPP_VERIFY_TOKEN || 'simulate-token',
  OWNER_WA_NUMBER: process.env.OWNER_WA_NUMBER || '923009999999',
  ADMIN_TOKEN: process.env.ADMIN_TOKEN || 'simulate-admin',
});

const outbox = [];
const whatsapp = {
  async sendText(to, body) {
    outbox.push({ to, body });
    return { ok: true };
  },
  async markRead() {
    return { ok: true };
  },
};

const app = createApp({
  config,
  deps: {
    whatsapp,
    ai: {
      async think() {
        return {
          ok: true,
          provider: 'simulate',
          model: 'fake',
          thought: 'He asks about meeting tomorrow. Routine, no decision needed.',
          reply: 'han yaar, kal baat karte hain',
          needsOwner: false,
          reason: '',
        };
      },
    },
  },
});

const server = app.listen(0, '127.0.0.1', async () => {
  const port = server.address().port;
  const payload = JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'waba-id',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { display_phone_number: '920000000000', phone_number_id: config.whatsapp.phoneNumberId || 'sim-phone-id' },
              contacts: [{ profile: { name: 'Test User' }, wa_id: waId }],
              messages: [{ from: waId, id: `wamid.SIM-${Date.now()}`, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: text } }],
            },
          },
        ],
      },
    ],
  });

  const signature = `sha256=${crypto.createHmac('sha256', config.whatsapp.appSecret).update(payload).digest('hex')}`;
  const response = await fetch(`http://127.0.0.1:${port}/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature },
    body: payload,
  });
  await app.locals.drainPending();

  console.log(`webhook status: ${response.status}`);
  for (const message of outbox) console.log(`reply to ${message.to}: ${message.body}`);
  console.log('\n--- digest ---');
  console.log(buildDigest(app.locals.store, config).text);

  server.close(() => process.exit(0));
});
