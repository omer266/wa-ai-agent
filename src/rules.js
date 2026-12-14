import { createFilePersistence } from './persistence.js';

/**
 * Owner corrections: per-contact rules. Edit data/rules.json by hand or use
 * POST /admin/rules.
 *
 * shape:
 * {
 *   "contacts": {
 *     "923001234567": {
 *       "name": "Ali",
 *       "alwaysReply": "han yaar, main shaam ko call karta hun",
 *       "neverReply": false,
 *       "note": "my cousin, talk casually"
 *     }
 *   }
 * }
 *
 * A missing or broken file means "no rules", never a crash. On a host without
 * a disk the rules live in memory only.
 */
export class RulesStore {
  constructor(dataDir, { logger = console, persistence } = {}) {
    this.logger = logger;
    this.persistence = persistence || createFilePersistence(dataDir, { logger, name: 'rules.json' });
    this.rules = this.#load();
  }

  #load() {
    let parsed;
    try {
      parsed = this.persistence.load();
    } catch (error) {
      this.logger.warn?.(`[rules] rules unreadable, ignoring them: ${error.message}`);
      return { contacts: {} };
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { contacts: {} };
    return { ...parsed, contacts: parsed.contacts && typeof parsed.contacts === 'object' ? parsed.contacts : {} };
  }

  save() {
    try {
      const result = this.persistence.save(this.rules);
      if (result && typeof result.then === 'function') {
        result.catch((error) => this.logger.warn?.(`[rules] background save failed: ${error.message}`));
      }
    } catch (error) {
      this.logger.warn?.(`[rules] could not save rules: ${error.message}`);
    }
  }

  get(waId) {
    return this.rules.contacts[String(waId)] || null;
  }

  all() {
    return this.rules;
  }

  set(waId, patch = {}) {
    const key = String(waId);
    const allowed = ['name', 'alwaysReply', 'neverReply', 'note'];
    const next = { ...(this.rules.contacts[key] || {}) };
    for (const field of allowed) {
      if (patch[field] !== undefined) next[field] = patch[field];
    }
    this.rules.contacts[key] = next;
    this.save();
    return next;
  }

  remove(waId) {
    const key = String(waId);
    const existed = Boolean(this.rules.contacts[key]);
    delete this.rules.contacts[key];
    if (existed) this.save();
    return existed;
  }
}
