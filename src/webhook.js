import crypto from 'node:crypto';

/** HMAC check of the raw request body against X-Hub-Signature-256. */
export function verifySignature({ appSecret, rawBody, header }) {
  if (!appSecret || !header) return false;
  const value = String(header);
  if (!value.startsWith('sha256=')) return false;
  const received = value.slice('sha256='.length).trim();
  if (!/^[a-f0-9]{64}$/i.test(received)) return false;

  const expected = crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(received.toLowerCase(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Pull incoming messages out of a webhook payload.
 * Groups/status are not delivered to Cloud API business numbers, but we still
 * skip anything that is not a direct message with a sender.
 */
export function extractIncoming(payload) {
  const out = [];
  if (!payload || payload.object !== 'whatsapp_business_account') return out;

  for (const entry of payload.entry || []) {
    for (const change of entry.changes || []) {
      const value = change?.value;
      if (!value || change.field !== 'messages') continue;
      const contacts = new Map((value.contacts || []).map((contact) => [String(contact.wa_id), contact.profile?.name || '']));
      for (const message of value.messages || []) {
        const from = message.from || message.from_user_id;
        if (!from) continue;
        out.push({
          message,
          contactName: contacts.get(String(from)) || '',
          phoneNumberId: value.metadata?.phone_number_id || '',
        });
      }
    }
  }
  return out;
}
