import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WorkQueue } from '../src/queue.js';
import { startApp, makeConfig, messagePayload, silentLogger } from './helpers.js';

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'wa-agent-queue-'));

test('the queue survives a new instance and dedupes by message id', () => {
  const dir = tempDir();
  const first = new WorkQueue(dir, { logger: silentLogger });
  assert.ok(first.add({ message: { id: 'wamid.1' }, contactName: 'Ali' }));
  assert.equal(first.add({ message: { id: 'wamid.1' }, contactName: 'Ali' }), null);
  assert.equal(first.add({ message: {} }), null);

  const second = new WorkQueue(dir, { logger: silentLogger });
  assert.equal(second.size(), 1);
  assert.equal(second.next().messageId, 'wamid.1');
  assert.equal(second.remove('wamid.1'), true);
  assert.equal(new WorkQueue(dir, { logger: silentLogger }).size(), 0);
});

test('a corrupt queue file starts empty and never throws', () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'queue.json'), '{not json at all');
  const queue = new WorkQueue(dir, { logger: silentLogger });
  assert.equal(queue.size(), 0);
  assert.ok(queue.add({ message: { id: 'wamid.after-corrupt' } }));
  assert.equal(new WorkQueue(dir, { logger: silentLogger }).size(), 1);
});

test('a message queued by a previous run is answered after a restart', async () => {
  const dir = tempDir();
  const payload = messagePayload({ id: 'wamid.RESTART', text: 'yaar kal milte hain?' });
  const incoming = payload.entry[0].changes[0].value.messages[0];

  // This is exactly what the webhook does before answering Meta.
  new WorkQueue(dir, { logger: silentLogger }).add({ message: incoming, contactName: 'Ali' });

  const harness = await startApp({ config: makeConfig({ DATA_DIR: dir }) });
  try {
    await harness.app.locals.drainPending();
    assert.equal(harness.whatsapp.sent.length, 1);
    assert.equal(harness.whatsapp.sent[0].to, '923001234567');
    assert.equal(harness.store.pendingEvents().length, 1);
    assert.equal(new WorkQueue(dir, { logger: silentLogger }).size(), 0);
  } finally {
    await harness.close();
  }
});

test('a corrupt state file starts clean and the agent still replies', async () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'state.json'), '{"contacts": [1,2,3], "events": "nope"');

  const harness = await startApp({ config: makeConfig({ DATA_DIR: dir }) });
  try {
    const health = await fetch(`${harness.base}/health`);
    assert.equal(health.status, 200);
    const body = await health.json();
    assert.equal(body.ok, true);
    assert.equal(typeof body.queue, 'number');

    await harness.sendWebhook(messagePayload({ id: 'wamid.CLEAN', text: 'hello' }));
    assert.equal(harness.whatsapp.sent.length, 1);
    assert.equal(harness.store.contacts().length, 1);
  } finally {
    await harness.close();
  }
});

test('/health returns 200 without any secret', async () => {
  const harness = await startApp({ config: makeConfig({ ADMIN_TOKEN: '', WHATSAPP_VERIFY_TOKEN: '', WHATSAPP_APP_SECRET: '' }) });
  try {
    const response = await fetch(`${harness.base}/health`);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.ok, true);
    assert.ok(Array.isArray(body.problems));
  } finally {
    await harness.close();
  }
});
