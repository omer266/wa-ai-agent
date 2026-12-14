import { loadDotEnv, loadConfig } from '../src/config.js';
import { createApp } from '../src/http.js';

/**
 * The only serverless entry point.
 *
 * Vercel runs this file as one Node.js function and calls the default export,
 * the Express app, for every request. There is no listener here: Vercel owns the
 * socket, and PORT is not used. `src/main.js` keeps the normal listener for
 * local runs.
 *
 * This module must never throw. The function starts even with no environment
 * variables at all: missing values are listed in /health `problems`, they do not
 * stop the app from loading. On Vercel the state store is in memory (no writable
 * disk), so contact memory, rules and the pending digest reset when the function
 * instance goes away.
 */
loadDotEnv();

const config = loadConfig();
const app = createApp({ config });

export default app;
