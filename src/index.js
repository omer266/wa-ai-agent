import { loadConfig, loadDotEnv } from './config.js';
import { createApp } from './server.js';
import { buildDigest } from './digest.js';

loadDotEnv();
const config = loadConfig();
const app = createApp({ config });
const store = app.locals.store;
const queue = app.locals.queue;
const agent = app.locals.agent;

const server = app.listen(config.port, '0.0.0.0', () => {
  console.log(`whatsapp agent listening on http://0.0.0.0:${config.port}`);
  console.log('webhook path: /webhook   health: /health');
  console.log(`AI order: ${config.ai.provider} -> ${config.ai.fallback || 'none'}   dry run: ${config.dryRun}`);
  console.log(`data dir: ${config.dataDir}   state store: ${store.kind}`);
  for (const problem of config.problems) console.warn(`[config] ${problem}`);
  for (const warning of config.warnings) console.warn(`[config] ${warning}`);
  if (queue.size()) console.log(`[queue] ${queue.size()} message(s) left from the last run, processing now`);
});

async function startup() {
  // 1. Finish anything the previous process did not finish.
  await app.locals.drainQueue();
  // 2. Then tell the owner what he missed, if his 24h window is open.
  await catchUp('startup');
}

// Catch-up: if the owner wrote recently (24h window still open) send what he missed.
async function catchUp(reason) {
  if (!config.owner.waNumber) return;
  if (!store.pendingEvents().length) return;
  if (!agent.ownerWindowOpen()) {
    console.log(`[digest] ${store.pendingEvents().length} unreported message(s) waiting; owner window closed.`);
    return;
  }
  const result = await agent.deliverDigest();
  if (result.count) console.log(`[digest] ${reason}: sent digest for ${result.count} message(s)`);
}

server.on('listening', () => {
  startup().catch((error) => console.error('[startup] failed:', error.message));
});

if (config.digest.intervalMinutes > 0) {
  setInterval(() => {
    catchUp('interval').catch((error) => console.error('[digest] interval failed:', error.message));
  }, config.digest.intervalMinutes * 60 * 1000).unref();
}

// A tiny on-demand dump for the console, no WhatsApp message involved.
if (process.argv.includes('--digest')) {
  console.log(buildDigest(store, config).text);
}

process.on('unhandledRejection', (error) => {
  console.error('[process] unhandled rejection:', error?.message || error);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    console.log(`\n${signal} received, closing server`);
    server.close(() => process.exit(0));
  });
}
