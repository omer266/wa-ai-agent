import express from 'express';
import crypto from 'node:crypto';
import { Store } from './store.js';
import { RulesStore } from './rules.js';
import { createAI } from './ai.js';
import { createWhatsApp } from './whatsapp.js';
import { createAgent } from './agent.js';
import { buildDigest } from './digest.js';
import { WorkQueue } from './queue.js';
import { createPersistence } from './persistence.js';
import { verifySignature, extractIncoming } from './webhook.js';

const safeEqual = (a = '', b = '') => {
  const bufferA = Buffer.from(String(a));
  const bufferB = Buffer.from(String(b));
  if (bufferA.length !== bufferB.length) return false;
  return crypto.timingSafeEqual(bufferA, bufferB);
};

const MAX_ATTEMPTS = 5;
const RETRY_DELAY_MS = 15000;

export function createApp({ config, logger = console, deps = {} }) {
  const store =
    deps.store ||
    new Store(config.dataDir, {
      logger,
      persistence: deps.persistence || createPersistence({ config, logger, name: 'state.json' }),
    });
  const rules =
    deps.rules ||
    new RulesStore(config.dataDir, {
      logger,
      persistence: createPersistence({ config, logger, name: 'rules.json' }),
    });
  const whatsapp = deps.whatsapp || createWhatsApp({ config, logger });
  const queue = deps.queue || new WorkQueue(config.dataDir, { logger, durable: config.durable });

  // Lazy AI: nothing is created until the first message needs a reply.
  let aiClient = deps.ai || null;
  const getAI = () => {
    if (!aiClient) {
      aiClient = createAI({ config, logger });
      logger.info?.('[ai] client created on first use');
    }
    return aiClient;
  };
  const ai = deps.ai || {
    think: (...args) => getAI().think(...args),
    providerOrder: () => (typeof getAI().providerOrder === 'function' ? getAI().providerOrder() : []),
  };

  const agent = deps.agent || createAgent({ config, store, rules, ai, whatsapp, logger });

  const app = express();
  app.disable('x-powered-by');

  const pending = new Set();
  const track = (promise) => {
    pending.add(promise);
    promise.finally(() => pending.delete(promise));
  };

  // ---------- durable queue worker ----------
  let draining = false;
  let drainAgain = false;
  let retryTimer = null;

  function scheduleRetry() {
    if (retryTimer) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      drainQueue().catch((error) => logger.error?.(`[queue] retry failed: ${error.message}`));
    }, RETRY_DELAY_MS);
    retryTimer.unref?.();
  }

  async function drainQueue() {
    if (draining) {
      drainAgain = true;
      return;
    }
    draining = true;
    try {
      for (;;) {
        const job = queue.next();
        if (!job) break;
        try {
          await agent.handleIncoming(job.incoming);
          queue.remove(job.id);
        } catch (error) {
          logger.error?.(`[queue] job ${job.messageId} failed: ${error.stack || error.message}`);
          const updated = queue.markFailed(job.id, error.message);
          if (!updated || updated.attempts >= MAX_ATTEMPTS) {
            queue.remove(job.id);
            logger.error?.(`[queue] gave up on ${job.messageId} after ${MAX_ATTEMPTS} attempts`);
          } else {
            scheduleRetry();
          }
          break;
        }
      }
    } finally {
      draining = false;
      if (drainAgain) {
        drainAgain = false;
        setImmediate(() => drainQueue().catch((error) => logger.error?.(`[queue] drain failed: ${error.message}`)));
      }
    }
  }

  app.locals.store = store;
  app.locals.rules = rules;
  app.locals.queue = queue;
  app.locals.agent = agent;
  app.locals.drainQueue = drainQueue;
  app.locals.drainPending = async () => {
    await drainQueue();
    while (pending.size) await Promise.allSettled([...pending]);
    await drainQueue();
  };

  // A serverless host stops the function after the response unless it provides
  // waitUntil. Load it lazily: it is optional, and only used there.
  let waitUntilPromise = null;
  function loadWaitUntil() {
    if (!waitUntilPromise) {
      waitUntilPromise = import('@vercel/functions')
        .then((mod) => (typeof mod.waitUntil === 'function' ? mod.waitUntil : null))
        .catch(() => null);
    }
    return waitUntilPromise;
  }

  // ---------- webhook ----------
  app.get('/webhook', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    if (mode === 'subscribe' && config.whatsapp.verifyToken && safeEqual(token, config.whatsapp.verifyToken)) {
      logger.info?.('[webhook] verified by Meta');
      return res.status(200).type('text/plain').send(String(challenge ?? ''));
    }
    logger.warn?.('[webhook] verification failed (mode or verify token mismatch)');
    return res.sendStatus(403);
  });

  app.post('/webhook', express.raw({ type: '*/*', limit: '1mb' }), async (req, res) => {
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
    const signature = req.get('x-hub-signature-256') || '';
    const signed = config.whatsapp.appSecret
      ? verifySignature({ appSecret: config.whatsapp.appSecret, rawBody, header: signature }) ||
        (config.allowUnsignedWebhook && !signature)
      : config.allowUnsignedWebhook;

    if (!signed) {
      logger.warn?.('[webhook] rejected: bad or missing X-Hub-Signature-256');
      return res.sendStatus(401);
    }

    let payload;
    try {
      payload = JSON.parse(rawBody.toString('utf8') || '{}');
    } catch {
      return res.sendStatus(400);
    }

    // Put every inbound message in the queue first, then answer Meta.
    // On a normal server the queue is on disk and the slow work runs after the
    // response; on a serverless host it runs inside this same request.
    let queued = 0;
    try {
      for (const incoming of extractIncoming(payload)) {
        if (queue.add(incoming)) queued += 1;
      }
    } catch (error) {
      logger.error?.(`[webhook] could not queue message: ${error.message}`);
    }

    const work = queued ? drainQueue() : null;

    try {
      if (!work) return res.sendStatus(200);

      if (!config.serverless) {
        // Long-running process: answer Meta now, work in the background.
        res.sendStatus(200);
        track(work);
        return undefined;
      }

      // Serverless: give the work to waitUntil when the host has it, so the
      // fast 200 stays and the function lives until the reply is sent. Without
      // waitUntil, finish the reply before the 200: slower, but never dropped.
      const waitUntil = await loadWaitUntil();
      if (waitUntil) {
        res.sendStatus(200);
        try {
          waitUntil(work);
        } catch (error) {
          logger.warn?.(`[serverless] waitUntil refused, finishing inline: ${error.message}`);
          await work;
        }
        return undefined;
      }

      await work;
      return res.sendStatus(200);
    } catch (error) {
      logger.error?.(`[webhook] reply work failed: ${error.stack || error.message}`);
      if (!res.headersSent) res.sendStatus(200);
      return undefined;
    }
  });

  // ---------- admin ----------
  const requireAdmin = (req, res, next) => {
    if (!config.adminToken) return res.status(503).json({ error: 'ADMIN_TOKEN is not set' });
    const token = req.get('x-admin-token') || req.query.token || '';
    if (!safeEqual(token, config.adminToken)) return res.status(401).json({ error: 'bad admin token' });
    return next();
  };

  // No secret needed: the host and uptime pingers use this.
  app.get('/health', (req, res) => {
    res.json({
      ok: true,
      uptimeSeconds: Math.round(process.uptime()),
      serverless: config.serverless,
      stateStore: store.kind,
      dryRun: config.dryRun,
      aiProviders: typeof ai.providerOrder === 'function' ? ai.providerOrder() : [],
      configured: {
        whatsappVerifyToken: Boolean(config.whatsapp.verifyToken),
        whatsappAppSecret: Boolean(config.whatsapp.appSecret),
        whatsappToken: Boolean(config.whatsapp.accessToken),
        phoneNumberId: Boolean(config.whatsapp.phoneNumberId),
        ownerNumber: Boolean(config.owner.waNumber),
        adminToken: Boolean(config.adminToken),
      },
      problems: config.problems,
      warnings: config.warnings || [],
      queue: queue.size(),
      pendingEvents: store.pendingEvents().length,
      contacts: store.contacts().length,
    });
  });

  app.get('/admin/digest', requireAdmin, async (req, res) => {
    const digest = buildDigest(store, config);
    if (req.query.deliver === '1' && digest.count) {
      await agent.deliverDigest();
    }
    res.json({ count: digest.count, text: digest.text, delivered: req.query.deliver === '1' && digest.count > 0 });
  });

  app.get('/admin/contacts', requireAdmin, (req, res) => {
    const contacts = store.contacts().map((contact) => ({
      waId: contact.waId,
      name: contact.name,
      inboundCount: contact.inboundCount,
      lastSeenAt: contact.lastSeenAt,
      lastReply: contact.lastReply || null,
      rule: rules.get(contact.waId),
    }));
    res.json({ contacts });
  });

  app.get('/admin/rules', requireAdmin, (req, res) => {
    res.json(rules.all());
  });

  app.post('/admin/rules', requireAdmin, express.json({ limit: '64kb' }), (req, res) => {
    const { waId, name, alwaysReply, neverReply, note } = req.body || {};
    if (!waId) return res.status(400).json({ error: 'waId is required (digits, with country code)' });
    const saved = rules.set(String(waId).replace(/\D/g, ''), { name, alwaysReply, neverReply, note });
    return res.json({ ok: true, waId: String(waId).replace(/\D/g, ''), rule: saved });
  });

  app.delete('/admin/rules/:waId', requireAdmin, (req, res) => {
    const removed = rules.remove(String(req.params.waId).replace(/\D/g, ''));
    res.json({ ok: removed });
  });

  // Local testing only: feed a fake inbound message. Works only in DRY_RUN.
  app.post('/admin/simulate', requireAdmin, express.json({ limit: '64kb' }), async (req, res) => {
    if (!config.dryRun) return res.status(409).json({ error: 'set DRY_RUN=true to use /admin/simulate' });
    const { from = '923001234567', name = 'Test User', text = 'hello', id } = req.body || {};
    const result = await agent.handleIncoming({
      message: { from: String(from).replace(/\D/g, ''), id: id || `sim-${Date.now()}`, type: 'text', timestamp: String(Math.floor(Date.now() / 1000)), text: { body: text } },
      contactName: name,
    });
    return res.json(result);
  });

  app.get('/', (req, res) => {
    res.json({ name: 'Ibrahim WhatsApp AI agent', webhook: 'GET/POST /webhook', health: '/health' });
  });

  // Never leak a stack trace, never crash on a bad request.
  app.use((error, req, res, next) => {
    logger.error?.(`[http] ${req.method} ${req.path} failed: ${error.message}`);
    if (res.headersSent) return next(error);
    return res.status(500).json({ error: 'internal error' });
  });

  return app;
}
