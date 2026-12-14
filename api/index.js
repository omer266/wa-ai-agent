import { loadDotEnv, loadConfig } from '../src/config.js';
import { createApp } from '../src/server.js';

/**
 * Vercel entry point.
 *
 * Vercel runs this file as one Node.js function and calls the exported Express
 * app for every request. There is no listener here: Vercel owns the socket, and
 * PORT is not used. `src/index.js` keeps the normal listener for local runs.
 *
 * On Vercel the state store is in memory (no writable disk), so contact memory,
 * rules and the pending digest reset when the function instance goes away.
 */
loadDotEnv();

const config = loadConfig();
const app = createApp({ config });

export default app;
