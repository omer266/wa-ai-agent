import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * The serverless path: api/index.js is the file Vercel runs. It must export the
 * Express app, keep the webhook handshake, answer /health, and touch no disk.
 */
test('the Vercel entry exports an app that answers /health and the webhook verify', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-agent-vercel-'));
  const saved = { VERCEL: process.env.VERCEL, DATA_DIR: process.env.DATA_DIR, WHATSAPP_VERIFY_TOKEN: process.env.WHATSAPP_VERIFY_TOKEN };

  process.env.VERCEL = '1'; // what Vercel sets for every function
  process.env.DATA_DIR = dir;
  process.env.WHATSAPP_VERIFY_TOKEN = 'vercel-verify-token';

  let server;
  try {
    const { default: app } = await import('../api/index.js');

    assert.equal(typeof app, 'function', 'the entry must export a request handler');
    assert.equal(app.locals.store.kind, 'memory');
    assert.equal(app.locals.queue.durable, false);

    server = await new Promise((resolve) => {
      const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
    });
    const base = `http://127.0.0.1:${server.address().port}`;

    const health = await fetch(`${base}/health`);
    assert.equal(health.status, 200);
    const body = await health.json();
    assert.equal(body.ok, true);
    assert.equal(body.serverless, true);
    assert.equal(body.stateStore, 'memory');
    assert.equal(typeof body.queue, 'number');
    assert.equal(body.contacts, 0);
    assert.ok(Array.isArray(body.problems));

    const verify = await fetch(`${base}/webhook?hub.mode=subscribe&hub.verify_token=vercel-verify-token&hub.challenge=98765`);
    assert.equal(verify.status, 200);
    assert.equal(await verify.text(), '98765');

    const wrong = await fetch(`${base}/webhook?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=98765`);
    assert.equal(wrong.status, 403);

    // No disk on Vercel: the empty store must not create a file.
    assert.deepEqual(fs.readdirSync(dir), []);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
