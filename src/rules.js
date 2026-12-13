import fs from 'node:fs';
import path from 'node:path';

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
 * A missing or broken file means "no rules", never a crash.
 */
export class RulesStore {
  constructor(dataDir, { logger = console } = {}) {
    this.file = path.join(dataDir, 'rules.json');
    this.logger = logger;
    this.rules = this.#load();
  }

  #load() {
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') {
        this.logger.warn?.(`[rules] rules file unreadable, ignoring it: ${error.message}`);
      }
      return { contacts: {} };
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { contacts: {} };
    return { ...parsed, contacts: parsed.contacts && typeof parsed.contacts === 'object' ? parsed.contacts : {} };
  }

  save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.rules, null, 2));
      fs.renameSync(tmp, this.file);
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
