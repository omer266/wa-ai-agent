import { buildDigest, alertText } from './digest.js';
import { classifyInbound, sanitizeReply, violatesSafety } from './policy.js';
import { buildSystemPrompt, buildUserMessage } from './persona.js';

/**
 * The agent: decides, remembers, replies, and records what the owner must see.
 */
export function createAgent({ config, store, rules, ai, whatsapp, logger = console, now = () => Date.now() }) {
  const lastAlertAt = new Map();

  function ownerWindowOpen() {
    const last = store.ownerLastSeen();
    if (!last) return false;
    return now() - last < config.digest.ownerWindowHours * 3600 * 1000;
  }

  async function send(to, text) {
    if (!to) return { ok: false, error: 'no recipient' };
    try {
      const result = await whatsapp.sendText(to, text);
      if (!result?.ok) {
        logger.warn?.(`[agent] send to ${to} failed: ${JSON.stringify(result?.error || {}).slice(0, 200)}`);
      }
      return result;
    } catch (error) {
      logger.error?.(`[agent] send to ${to} threw: ${error.message}`);
      return { ok: false, error: error.message };
    }
  }

  function sanitize(text) {
    return sanitizeReply(text, { maxChars: config.reply.maxChars, maxLines: config.reply.maxLines });
  }

  const safeHolding = () => sanitize(config.reply.holding);

  async function deliverDigest() {
    const digest = buildDigest(store, config);
    if (!digest.count) {
      await send(config.owner.waNumber, 'koi naya message nahi hai yaar');
      return { count: 0 };
    }
    await send(config.owner.waNumber, digest.text);
    store.markDigested(digest.ids, now());
    store.addDigest({ at: now(), text: digest.text, count: digest.count, delivered: true });
    return { count: digest.count, text: digest.text };
  }

  async function handleOwnerMessage({ message }) {
    const text = String(message.text?.body || '').trim();
    const cmd = text.toLowerCase();
    store.ownerSeen(now());
    store.markSeen(message.id, now());

    if (/^(digest|summary|update|kya hua|kia hua)\b/.test(cmd)) {
      const result = await deliverDigest();
      return { status: 'owner_digest', count: result.count };
    }

    if (/^(help|commands|\?)/.test(cmd)) {
      await send(
        config.owner.waNumber,
        'commands:\ndigest - jo messages aaye\nbaqi: /admin/rules endpoint se contact rules',
      );
      return { status: 'owner_help' };
    }

    // Any message from him means he is online: catch him up, then ack.
    const result = await deliverDigest();
    return { status: result.count ? 'owner_digest_auto' : 'owner_noop', count: result.count };
  }

  async function handleIncoming({ message, contactName }) {
    const waId = String(message.from || message.from_user_id || '');
    const text = String(message.text?.body || '').trim();

    // Hard rules, enforced before anything else.
    if (!waId) return { status: 'ignored', reason: 'no_sender' };
    if (message.type !== 'text' || !text) return { status: 'ignored', reason: 'not_text' };
    if (waId === 'status@broadcast') return { status: 'ignored', reason: 'status' };
    if (store.isDuplicate(message.id)) return { status: 'ignored', reason: 'duplicate' };

    // Owner messages are marked seen in handleOwnerMessage. Everyone else is
    // marked only after the reply, so a replayed queue job still gets answered.
    if (config.owner.waNumber && waId === config.owner.waNumber) {
      return handleOwnerMessage({ message });
    }

    const at = now();
    const contact = store.touchContact(waId, contactName, at);
    store.appendHistory(waId, { role: 'them', text: text.slice(0, 500), at });

    const rule = rules.get(waId);
    const { action, reasons, signals } = classifyInbound({
      text,
      waId,
      importantContacts: config.importantContacts,
      rule,
    });

    if (action === 'ignore') return { status: 'ignored', reason: 'rule_never_reply' };

    let reply = '';
    let thought = '';
    let needsOwner = action === 'escalate';
    const reasonsOut = [...reasons];
    let provider = null;
    let model = null;

    if (rule?.alwaysReply) {
      reply = sanitize(rule.alwaysReply);
      reasonsOut.push('rule_always_reply');
    } else if (action === 'escalate') {
      // Important contact, money, personal data, urgency or emotion:
      // do not let the model guess. Safe holding line + owner summary.
      reply = safeHolding();
      reasonsOut.push('needs_you');
    } else {
      const systemPrompt = buildSystemPrompt({ config, contact, rule, signals, reasons });
      const userMessage = buildUserMessage({ text, signals });
      const result = await ai.think({ systemPrompt, userMessage, logger });

      if (!result.ok) {
        reply = safeHolding();
        needsOwner = true;
        reasonsOut.push('ai_failed');
        logger.warn?.(`[agent] AI failed for ${waId}: ${result.error}`);
      } else {
        thought = result.thought;
        provider = result.provider;
        model = result.model;
        const clean = sanitize(result.reply);
        if (violatesSafety(clean)) {
          reply = safeHolding();
          needsOwner = true;
          reasonsOut.push('ai_unsafe');
          logger.warn?.(`[agent] blocked unsafe AI reply for ${waId}`);
        } else {
          reply = clean;
        }
        if (result.needsOwner) {
          needsOwner = true;
          reply = safeHolding();
          reasonsOut.push(result.reason ? `ai: ${result.reason}` : 'ai_unsure');
        }
      }
    }

    if (!reply) reply = safeHolding();

    const sendResult = await send(waId, reply);
    const delivered = sendResult?.ok !== false;
    if (!delivered) {
      needsOwner = true;
      reasonsOut.push('send_failed');
    }
    store.markSeen(message.id, now());

    const atAfter = now();
    store.appendHistory(waId, { role: 'us', text: reply, at: atAfter });
    store.setLastReply(waId, reply, atAfter);

    const event = {
      id: message.id || `local-${atAfter}`,
      at: atAfter,
      waId,
      name: contact.name || '',
      inbound: text.slice(0, 500),
      reply,
      thought,
      reasons: [...new Set(reasonsOut)],
      needsOwner,
      delivered,
      provider,
      model,
      digestedAt: null,
    };
    store.addEvent(event);

    if (needsOwner && config.digest.instantAlerts && ownerWindowOpen()) {
      const last = lastAlertAt.get(waId) || 0;
      if (now() - last > 30 * 60 * 1000) {
        lastAlertAt.set(waId, now());
        await send(config.owner.waNumber, alertText(event, config));
      }
    }

    logger.info?.(
      `[agent] ${needsOwner ? 'flagged' : 'replied'} ${contact.name || waId}: ${text.slice(0, 60)} -> ${reply.slice(0, 80)}`,
    );

    return { status: needsOwner ? 'escalated' : 'replied', reply, needsOwner, reasons: event.reasons };
  }

  return { handleIncoming, handleOwnerMessage, ownerWindowOpen, safeHolding, deliverDigest };
}
