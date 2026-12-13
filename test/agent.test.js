import test from 'node:test';
import assert from 'node:assert/strict';
import { startApp, makeConfig, fakeAi, messagePayload } from './helpers.js';

test('money talk is escalated: holding reply, no free answer, flagged for owner', async () => {
  const ai = fakeAi({ reply: 'han yaar 5000 bhej deta hun' });
  const harness = await startApp({ ai });
  try {
    await harness.sendWebhook(messagePayload({ text: 'bhai 5000 udhaar de de' }));
    assert.equal(harness.whatsapp.sent.length, 1);
    assert.equal(harness.whatsapp.sent[0].body, 'abhi thoda busy hun yaar, thodi der mein khud reply karta hun');

    const event = harness.store.pendingEvents()[0];
    assert.equal(event.needsOwner, true);
    assert.ok(event.reasons.includes('money'));
  } finally {
    await harness.close();
  }
});

test('an important contact always gets a holding reply', async () => {
  const harness = await startApp({ config: makeConfig({ IMPORTANT_CONTACTS: '923001234567' }) });
  try {
    await harness.sendWebhook(messagePayload({ text: 'sab theek?' }));
    const event = harness.store.pendingEvents()[0];
    assert.equal(event.needsOwner, true);
    assert.ok(event.reasons.includes('important_contact'));
    assert.equal(harness.whatsapp.sent[0].body, 'abhi thoda busy hun yaar, thodi der mein khud reply karta hun');
  } finally {
    await harness.close();
  }
});

test('an unsafe generated reply is replaced and flagged', async () => {
  const ai = fakeAi({ reply: 'han main tumhe 2000 transfer kar deta hun' });
  const harness = await startApp({ ai });
  try {
    await harness.sendWebhook(messagePayload({ text: 'kal ka scene kya hai' }));
    assert.equal(harness.whatsapp.sent[0].body, 'abhi thoda busy hun yaar, thodi der mein khud reply karta hun');
    const event = harness.store.pendingEvents()[0];
    assert.ok(event.reasons.includes('ai_unsafe'));
    assert.equal(event.needsOwner, true);
  } finally {
    await harness.close();
  }
});

test('AI failure falls back to the holding reply and is recorded', async () => {
  const ai = {
    async think() {
      return { ok: false, error: 'groq 429: rate limited | gemini 500: boom' };
    },
  };
  const harness = await startApp({ ai });
  try {
    await harness.sendWebhook(messagePayload({ text: 'hello' }));
    assert.equal(harness.whatsapp.sent[0].body, 'abhi thoda busy hun yaar, thodi der mein khud reply karta hun');
    const event = harness.store.pendingEvents()[0];
    assert.ok(event.reasons.includes('ai_failed'));
  } finally {
    await harness.close();
  }
});

test('owner rules: always reply, never reply', async () => {
  const harness = await startApp();
  try {
    let response = await harness.admin('/admin/rules', {
      method: 'POST',
      body: JSON.stringify({ waId: '923001234567', alwaysReply: 'han bhai, main baad mein call karta hun', note: 'cousin' }),
    });
    assert.equal(response.status, 200);

    await harness.sendWebhook(messagePayload({ id: 'wamid.RULE-1', text: 'kuch bhi' }));
    assert.equal(harness.whatsapp.sent.at(-1).body, 'han bhai, main baad mein call karta hun');
    assert.equal(harness.ai.calls.length, 0);

    response = await harness.admin('/admin/rules', {
      method: 'POST',
      body: JSON.stringify({ waId: '923001234567', neverReply: true }),
    });
    assert.equal(response.body.rule.neverReply, true);

    await harness.sendWebhook(messagePayload({ id: 'wamid.RULE-2', text: 'phir se' }));
    assert.equal(harness.whatsapp.sent.length, 1);
    assert.equal(harness.store.pendingEvents().length, 1);
  } finally {
    await harness.close();
  }
});

test('admin endpoints are protected and the digest lists what happened', async () => {
  const harness = await startApp({ ai: fakeAi({ reply: 'bas yaar, chill' }) });
  try {
    const noToken = await fetch(`${harness.base}/admin/digest`);
    assert.equal(noToken.status, 401);

    await harness.sendWebhook(messagePayload({ text: 'kya scene hai' }));

    const digest = await harness.admin('/admin/digest');
    assert.equal(digest.status, 200);
    assert.equal(digest.body.count, 1);
    assert.match(digest.body.text, /Ali/);
    assert.match(digest.body.text, /kya scene hai/);
    assert.match(digest.body.text, /bas yaar, chill/);

    // Preview does not consume events; delivering does.
    assert.equal(harness.store.pendingEvents().length, 1);
    const delivered = await harness.admin('/admin/digest?deliver=1');
    assert.equal(delivered.body.delivered, true);
    assert.equal(harness.store.pendingEvents().length, 0);
    assert.equal(harness.whatsapp.sent.at(-1).to, '923000000001');
  } finally {
    await harness.close();
  }
});

test('owner message auto-delivers the digest and marks him online', async () => {
  const harness = await startApp();
  try {
    await harness.sendWebhook(messagePayload({ text: 'kal milte hain?', id: 'wamid.A' }));
    harness.whatsapp.sent.length = 0;

    await harness.sendWebhook(messagePayload({ from: '923000000001', name: 'Ibrahim', id: 'wamid.OWNER', text: 'back' }));
    assert.equal(harness.whatsapp.sent.length, 1);
    assert.equal(harness.whatsapp.sent[0].to, '923000000001');
    assert.match(harness.whatsapp.sent[0].body, /kal milte hain/);
    assert.equal(harness.store.pendingEvents().length, 0);
  } finally {
    await harness.close();
  }
});

test('the reply is trimmed to the line and character limits', async () => {
  const long = 'line one *bold* markdown\nline two\nline three\nline four';
  const harness = await startApp({ ai: fakeAi({ reply: long }) });
  try {
    await harness.sendWebhook(messagePayload({ text: 'kuch batao' }));
    const sent = harness.whatsapp.sent[0].body;
    assert.ok(sent.split('\n').length <= 3);
    assert.ok(!sent.includes('*'));
    assert.ok(sent.length <= 320);
  } finally {
    await harness.close();
  }
});

test('/admin/simulate only works in dry-run mode', async () => {
  const harness = await startApp();
  try {
    const blocked = await harness.admin('/admin/simulate', {
      method: 'POST',
      body: JSON.stringify({ from: '923001111111', text: 'hi' }),
    });
    assert.equal(blocked.status, 409);
  } finally {
    await harness.close();
  }

  const dry = await startApp({ config: makeConfig({ DRY_RUN: 'true' }) });
  try {
    const ok = await dry.admin('/admin/simulate', {
      method: 'POST',
      body: JSON.stringify({ from: '923001111111', name: 'Sara', text: 'hi' }),
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.status, 'replied');
  } finally {
    await dry.close();
  }
});
