/** WhatsApp Cloud API client. Official Meta API only. */

export function createWhatsApp({ config, fetchImpl = globalThis.fetch, logger = console }) {
  const wa = config.whatsapp;

  async function sendText(to, body) {
    if (config.dryRun) {
      logger.info?.(`[dry-run] would reply to ${to}: ${body.replace(/\n/g, ' / ')}`);
      return { ok: true, dryRun: true };
    }
    if (!wa.accessToken || !wa.phoneNumberId) {
      throw new Error('WHATSAPP_TOKEN or WHATSAPP_PHONE_NUMBER_ID is missing');
    }
    const url = `${wa.baseUrl}/${wa.apiVersion}/${wa.phoneNumberId}/messages`;
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${wa.accessToken}`,
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: String(to),
        type: 'text',
        text: { preview_url: false, body },
      }),
      signal: AbortSignal.timeout(20000),
    });

    const raw = await response.text();
    let data = null;
    try {
      data = raw ? JSON.parse(raw) : null;
    } catch {
      data = { raw };
    }
    if (!response.ok) {
      logger.error?.(`[whatsapp] send failed ${response.status}: ${raw.slice(0, 300)}`);
      return { ok: false, status: response.status, error: data };
    }
    return { ok: true, status: response.status, data };
  }

  /** Best effort "read" receipt. Never blocks a reply. */
  async function markRead(messageId) {
    if (config.dryRun || !wa.accessToken || !wa.phoneNumberId || !messageId) return { ok: false };
    try {
      const response = await fetchImpl(`${wa.baseUrl}/${wa.apiVersion}/${wa.phoneNumberId}/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${wa.accessToken}` },
        body: JSON.stringify({ messaging_product: 'whatsapp', status: 'read', message_id: messageId }),
        signal: AbortSignal.timeout(10000),
      });
      return { ok: response.ok };
    } catch {
      return { ok: false };
    }
  }

  return { sendText, markRead };
}
