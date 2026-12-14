import fs from 'node:fs';
import path from 'node:path';

/**
 * Small disk-backed work queue.
 *
 * The webhook handler writes the raw inbound message here BEFORE it answers
 * Meta with 200. If the process dies (deploy, restart, crash) the message is
 * still on disk and is processed on the next start. Jobs are keyed by WhatsApp
 * message id, so duplicate deliveries are ignored.
 *
 * On a host without a writable disk set `durable: false`: the queue then keeps
 * jobs in memory only, and the webhook finishes the reply inside the same
 * request. Nothing is written, and nothing is lost that could have been saved.
 */
export class WorkQueue {
  constructor(dataDir, { logger = console, maxJobs = 500, durable = true } = {}) {
    this.dir = dataDir;
    this.file = path.join(dataDir, 'queue.json');
    this.logger = logger;
    this.maxJobs = maxJobs;
    this.durable = durable;
    this.jobs = [];
    this.#load();
  }

  #load() {
    if (!this.durable) return;
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') {
        this.logger.warn?.(`[queue] ignoring unreadable queue file: ${error.message}`);
      }
      return;
    }
    if (!parsed || !Array.isArray(parsed.jobs)) return;
    this.jobs = parsed.jobs.filter(
      (job) =>
        job &&
        typeof job === 'object' &&
        typeof job.messageId === 'string' &&
        job.incoming &&
        typeof job.incoming === 'object',
    );
  }

  persist() {
    if (!this.durable) return;
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ version: 1, jobs: this.jobs }, null, 2));
      fs.renameSync(tmp, this.file);
    } catch (error) {
      // A full or read-only disk must never take the agent down.
      this.logger.warn?.(`[queue] could not save queue: ${error.message}`);
    }
  }

  /** Add one inbound message. Returns the job, or null if it is a duplicate. */
  add(incoming) {
    const messageId = incoming?.message?.id;
    if (!messageId) return null;
    if (this.jobs.some((job) => job.messageId === messageId)) return null;

    if (this.jobs.length >= this.maxJobs) {
      const dropped = this.jobs.shift();
      this.logger.warn?.(`[queue] queue full, dropping oldest job ${dropped?.messageId}`);
    }

    const job = {
      id: String(messageId),
      messageId: String(messageId),
      receivedAt: Date.now(),
      attempts: 0,
      lastError: null,
      incoming,
    };
    this.jobs.push(job);
    this.persist();
    return job;
  }

  next() {
    return this.jobs[0] || null;
  }

  remove(id) {
    const before = this.jobs.length;
    this.jobs = this.jobs.filter((job) => job.id !== id);
    if (this.jobs.length !== before) this.persist();
    return this.jobs.length !== before;
  }

  markFailed(id, error) {
    const job = this.jobs.find((item) => item.id === id);
    if (!job) return null;
    job.attempts += 1;
    job.lastError = String(error || 'unknown error').slice(0, 300);
    this.persist();
    return job;
  }

  size() {
    return this.jobs.length;
  }

  list() {
    return this.jobs.map((job) => ({
      id: job.id,
      messageId: job.messageId,
      receivedAt: job.receivedAt,
      attempts: job.attempts,
      lastError: job.lastError,
    }));
  }
}
