import fs from 'node:fs';
import path from 'node:path';

/**
 * Storage backend for the state and the owner rules.
 *
 * Two methods only:
 *   load()      -> a plain object, or null when nothing is stored yet
 *   save(state) -> nothing, or a Promise (callers tolerate both)
 *
 * Default: a JSON file in DATA_DIR. Good for a local run and for an always-on
 * machine.
 *
 * A serverless host (Vercel) gives a function no writable disk, so it uses the
 * memory backend. State then lives only as long as the warm function instance.
 * A Vercel KV or Upstash Redis backend can implement these same two methods
 * later: `save` may return a promise, and `load` may be replaced by a warm
 * cache that is filled on the first request.
 */

export function createFilePersistence(dataDir, { logger = console, name = 'state.json' } = {}) {
  const file = path.join(dataDir, name);

  return {
    kind: 'file',
    file,
    load() {
      try {
        return JSON.parse(fs.readFileSync(file, 'utf8'));
      } catch (error) {
        if (error.code !== 'ENOENT') {
          logger.warn?.(`[store] ${name} unreadable, starting clean: ${error.message}`);
        }
        return null;
      }
    },
    save(state) {
      try {
        fs.mkdirSync(dataDir, { recursive: true });
        const tmp = `${file}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
        fs.renameSync(tmp, file);
      } catch (error) {
        // A read-only or full disk must never take the agent down.
        logger.warn?.(`[store] could not save ${name}: ${error.message}`);
      }
    },
  };
}

export function createMemoryPersistence() {
  let snapshot = null;
  return {
    kind: 'memory',
    load: () => snapshot,
    save: (state) => {
      snapshot = state;
    },
  };
}

/** Pick the backend from the config: file when durable, memory when not. */
export function createPersistence({ config, logger = console, name = 'state.json' }) {
  return config.durable
    ? createFilePersistence(config.dataDir, { logger, name })
    : createMemoryPersistence();
}
