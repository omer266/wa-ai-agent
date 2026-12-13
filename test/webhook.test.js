import test from 'node:test';
import assert from 'node:assert/strict';
import { startApp, makeConfig, messagePayload } from './helpers.js';

test('GET /webhook returns the challenge for the right token', async () => {
  const harness = await startApp();
  try {
    const ok = await fetch(`${harness.base}/webhook?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=12345`);
    assert.equal(ok.status, 200);
    assert.equal(await ok.text(), '12345');

    const bad = await fetch(`${harness.base}/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=12345`);
    assert.equal(bad.status, 403);
  } finally {
    await harness.close();
  }
});

test('POST /webhook rejects a bad signature and does nothing', async () => {
  const harness = await startApp();
  try {
    const response = await harness.sendWebhook(messagePayload(), { signature: 'sha256=' + 'a'.repeat(64) });
    assert.equal(response.status, 401);
    assert.equal(harness.whatsapp.sent.length, 0);
    assert.equal(harness.ai.calls.length, 0);
    assert.equal(harness.store.contacts().length, 0);

    const missing = await harness.sendWebhook(messagePayload(), { signature: '' });
    assert.equal(missing.status, 401);
  } finally {
    await harness.close();
  }
});

test('a signed text message gets one reply through the Cloud API client', async () => {
  const harness = await startApp();
  try {
    const response = await harness.sendWebhook(messagePayload({ text: 'yaar kal milte hain?' }));
    assert.equal(response.status, 200);

    assert.equal(harness.whatsapp.sent.length, 1);
    assert.equal(harness.whatsapp.sent[0].to, '923001234567');
    assert.equal(harness.whatsapp.sent[0].body, 'han yaar theek he');

    const contact = harness.store.getContact('923001234567');
    assert.equal(contact.name, 'Ali');
    assert.deepEqual(contact.history.map((entry) => entry.role), ['them', 'us']);
    assert.equal(contact.history[1].text, 'han yaar theek he');

    const events = harness.store.pendingEvents();
    assert.equal(events.length, 1);
    assert.equal(events[0].inbound, 'yaar kal milte hain?');
    assert.equal(events[0].needsOwner, false);

    // AI saw the persona prompt and the recent chat memory.
    assert.match(harness.ai.calls[0].systemPrompt, /Ibrahim Umer/);
    assert.match(harness.ai.calls[0].userMessage, /kal milte hain/);
  } finally {
    await harness.close();
  }
});

test('the same message id is answered only once', async () => {
  const harness = await startApp();
  try {
    await harness.sendWebhook(messagePayload({ id: 'wamid.DUPE' }));
    await harness.sendWebhook(messagePayload({ id: 'wamid.DUPE' }));
    assert.equal(harness.whatsapp.sent.length, 1);
    assert.equal(harness.ai.calls.length, 1);
    assert.equal(harness.store.pendingEvents().length, 1);
  } finally {
    await harness.close();
  }
});

test('non-text messages, statuses and unknown payloads are ignored', async () => {
  const harness = await startApp();
  try {
    await harness.sendWebhook(messagePayload({ id: 'wamid.IMG', type: 'image' }));
    await harness.sendWebhook({ object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ field: 'messages', value: { statuses: [{ id: 'x', status: 'delivered' }] } }] }] });
    await harness.sendWebhook({ object: 'page', entry: [] });
    assert.equal(harness.whatsapp.sent.length, 0);
    assert.equal(harness.store.pendingEvents().length, 0);
  } finally {
    await harness.close();
  }
});

test('missing signature is rejected unless ALLOW_UNSIGNED_WEBHOOK is set', async () => {
  const strict = await startApp();
  try {
    const payload = messagePayload();
    const response = await strict.sendWebhook(payload, { signature: '' });
    assert.equal(response.status, 401);
  } finally {
    await strict.close();
  }

  const lenient = await startApp({ config: makeConfig({ ALLOW_UNSIGNED_WEBHOOK: 'true' }) });
  try {
    const response = await lenient.sendWebhook(messagePayload(), { signature: '' });
    assert.equal(response.status, 200);
    assert.equal(lenient.whatsapp.sent.length, 1);
  } finally {
    await lenient.close();
  }
});
