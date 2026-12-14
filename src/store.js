import { createFilePersistence } from './persistence.js';

const SEEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const HISTORY_LIMIT = 24;
const EVENT_LIMIT = 2000;
const DIGEST_LIMIT = 30;

function emptyState() {
  return {
    version: 1,
    contacts: {},
    events: [],
    seen: {},
    digests: [],
    owner: { lastMessageAt: null },
  };
}

const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/**
 * Small contact/event store on top of a persistence backend (see persistence.js).
 *
 * Fail-safe by design: a missing, empty or corrupt state starts a clean state
 * and never crashes the server. On a host without a disk the backend keeps the
 * state in memory, so an empty store is the normal path there, not an error.
 */
export class Store {
  constructor(dataDir, { logger = console, persistence } = {}) {
    this.logger = logger;
    this.persistence = persistence || createFilePersistence(dataDir, { logger, name: 'state.json' });
    this.kind = this.persistence.kind;
    this.state = this.#load();
  }

  #load() {
    let parsed;
    try {
      parsed = this.persistence.load();
    } catch (error) {
      this.logger.warn?.(`[store] state unreadable, starting clean: ${error.message}`);
      return emptyState();
    }
    if (parsed === null || parsed === undefined) return emptyState();
    if (!isPlainObject(parsed)) {
      this.logger.warn?.('[store] state is not an object, starting clean');
      return emptyState();
    }

    const state = emptyState();
    state.contacts = isPlainObject(parsed.contacts) ? parsed.contacts : {};
    state.seen = isPlainObject(parsed.seen) ? parsed.seen : {};
    state.events = Array.isArray(parsed.events) ? parsed.events.filter(isPlainObject) : [];
    state.digests = Array.isArray(parsed.digests) ? parsed.digests.filter(isPlainObject) : [];
    state.owner = isPlainObject(parsed.owner)
      ? { lastMessageAt: Number(parsed.owner.lastMessageAt) || null }
      : { lastMessageAt: null };

    for (const [key, contact] of Object.entries(state.contacts)) {
      if (!isPlainObject(contact)) {
        delete state.contacts[key];
        continue;
      }
      contact.waId = String(contact.waId || key);
      contact.name = typeof contact.name === 'string' ? contact.name : '';
      contact.history = Array.isArray(contact.history)
        ? contact.history.filter(isPlainObject).slice(-HISTORY_LIMIT)
        : [];
      contact.inboundCount = Number(contact.inboundCount) || 0;
      contact.firstSeenAt = Number(contact.firstSeenAt) || null;
      contact.lastSeenAt = Number(contact.lastSeenAt) || null;
    }
    return state;
  }

  save() {
    try {
      const result = this.persistence.save(this.state);
      // A remote backend (KV, Redis) may be async. Never block a reply on it.
      if (result && typeof result.then === 'function') {
        result.catch((error) => this.logger.warn?.(`[store] background save failed: ${error.message}`));
      }
    } catch (error) {
      this.logger.warn?.(`[store] could not save state: ${error.message}`);
    }
  }

  // ---------- dedupe ----------
  isDuplicate(messageId) {
    return Boolean(messageId && this.state.seen[messageId]);
  }

  markSeen(messageId, at = Date.now()) {
    if (!messageId) return;
    this.state.seen[messageId] = at;
    const cutoff = at - SEEN_TTL_MS;
    for (const [id, ts] of Object.entries(this.state.seen)) {
      if (ts < cutoff) delete this.state.seen[id];
    }
    this.save();
  }

  // ---------- contacts / memory ----------
  touchContact(waId, name, at = Date.now()) {
    const key = String(waId);
    const contact =
      this.state.contacts[key] ||
      (this.state.contacts[key] = {
        waId: key,
        name: '',
        firstSeenAt: at,
        lastSeenAt: at,
        inboundCount: 0,
        history: [],
      });
    if (name) contact.name = name;
    contact.lastSeenAt = at;
    contact.inboundCount += 1;
    this.save();
    return contact;
  }

  getContact(waId) {
    return this.state.contacts[String(waId)] || null;
  }

  appendHistory(waId, entry) {
    const contact = this.getContact(waId);
    if (!contact) return;
    contact.history.push(entry);
    if (contact.history.length > HISTORY_LIMIT) {
      contact.history.splice(0, contact.history.length - HISTORY_LIMIT);
    }
    this.save();
  }

  setLastReply(waId, text, at = Date.now()) {
    const contact = this.getContact(waId);
    if (!contact) return;
    contact.lastReply = text;
    contact.lastReplyAt = at;
    this.save();
  }

  contacts() {
    return Object.values(this.state.contacts);
  }

  // ---------- event log / digest ----------
  addEvent(event) {
    this.state.events.push(event);
    if (this.state.events.length > EVENT_LIMIT) {
      this.state.events.splice(0, this.state.events.length - EVENT_LIMIT);
    }
    this.save();
    return event;
  }

  pendingEvents() {
    return this.state.events.filter((event) => !event.digestedAt);
  }

  markDigested(ids, at = Date.now()) {
    const set = new Set(ids);
    let count = 0;
    for (const event of this.state.events) {
      if (set.has(event.id) && !event.digestedAt) {
        event.digestedAt = at;
        count += 1;
      }
    }
    if (count) this.save();
    return count;
  }

  addDigest(record) {
    this.state.digests.push(record);
    if (this.state.digests.length > DIGEST_LIMIT) {
      this.state.digests.splice(0, this.state.digests.length - DIGEST_LIMIT);
    }
    this.save();
  }

  ownerSeen(at = Date.now()) {
    this.state.owner.lastMessageAt = at;
    this.save();
  }

  ownerLastSeen() {
    return this.state.owner?.lastMessageAt || null;
  }
}
