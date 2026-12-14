import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const entryPath = path.join(repoRoot, 'api', 'index.js');

/**
 * Vercel turns `app.js`, `index.js` and `server.js` at the project root or in
 * `src/` into the function entry. If one of those exists, Vercel ignores
 * api/index.js and fails with "Invalid export found in module". Keep them out.
 */
test('no file name that Vercel auto-detects as the app entry exists', () => {
  const names = ['app.js', 'index.js', 'server.js'];
  for (const name of names) {
    assert.equal(fs.existsSync(path.join(repoRoot, name)), false, `${name} in the root would become a function`);
    assert.equal(fs.existsSync(path.join(repoRoot, 'src', name)), false, `src/${name} would become a function`);
  }
  assert.equal(fs.existsSync(entryPath), true, 'api/index.js must exist');
});

/**
 * Start api/index.js the way Vercel does: import the module, hand it requests.
 * The child process gets an empty (or almost empty) environment, so a missing
 * value must show up in /health, never as an import crash.
 */
function runEntry(env) {
  const scriptPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wa-entry-')), 'run.mjs');
  fs.writeFileSync(
    scriptPath,
    `const { default: app } = await import(${JSON.stringify(pathToFileURL(entryPath).href)});
if (typeof app !== 'function') {
  console.log('RESULT ' + JSON.stringify({ error: 'default export is not a function' }));
  process.exit(1);
}
const server = await new Promise((resolve) => {
  const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
});
const base = 'http://127.0.0.1:' + server.address().port;
try {
  const root = await fetch(base + '/');
  const health = await fetch(base + '/health');
  console.log('RESULT ' + JSON.stringify({
    rootStatus: root.status,
    rootBody: await root.json(),
    healthStatus: health.status,
    healthBody: await health.json(),
    stateStore: app.locals.store.kind,
  }));
} finally {
  server.close();
}
`,
    'utf8',
  );

  const result = spawnSync(process.execPath, [scriptPath], {
    cwd: repoRoot,
    env,
    encoding: 'utf8',
    timeout: 60000,
  });
  assert.equal(result.status, 0, `child failed: ${result.stderr || result.stdout}`);
  const line = result.stdout.split('\n').find((item) => item.startsWith('RESULT '));
  assert.ok(line, `no RESULT line: ${result.stdout} ${result.stderr}`);
  return JSON.parse(line.slice('RESULT '.length));
}

test('api/index.js answers / and /health with no environment variables at all', () => {
  const out = runEntry({});
  assert.equal(out.rootStatus, 200);
  assert.equal(out.rootBody.webhook, 'GET/POST /webhook');
  assert.equal(out.healthStatus, 200);
  assert.equal(out.healthBody.ok, true);
  assert.ok(Array.isArray(out.healthBody.problems));
  assert.ok(out.healthBody.problems.length > 0, 'missing vars must be reported');
  assert.ok(out.healthBody.problems.some((item) => item.includes('WHATSAPP_VERIFY_TOKEN')));
  assert.ok(out.healthBody.problems.some((item) => item.includes('GROQ_API_KEY')));
  assert.deepEqual(out.healthBody.warnings, []);
});

test('api/index.js answers with only VERCEL=1 and uses the memory store', () => {
  const out = runEntry({ VERCEL: '1' });
  assert.equal(out.rootStatus, 200);
  assert.equal(out.healthStatus, 200);
  assert.equal(out.healthBody.ok, true);
  assert.equal(out.healthBody.serverless, true);
  assert.equal(out.healthBody.stateStore, 'memory');
  assert.equal(out.stateStore, 'memory');
  assert.ok(out.healthBody.problems.length > 0);
  assert.equal(out.healthBody.warnings.length, 1);
});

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
