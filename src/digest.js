import { describeReasons } from './policy.js';

export function formatTime(ts, timezone = 'Asia/Karachi') {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toISOString().slice(5, 16).replace('T', ' ');
  }
}

const trim = (text, max) => {
  const value = String(text || '').replace(/\s+/g, ' ').trim();
  return value.length > max ? `${value.slice(0, max)}…` : value;
};

/** One short alert for the owner. Only sent inside the 24h window. */
export function alertText(event, config) {
  const who = event.name ? `${event.name} (+${event.waId})` : `+${event.waId}`;
  const why = describeReasons(event.reasons).join(', ');
  return `⚠️ ${who}\n"${trim(event.inbound, 160)}"\njawab: "${trim(event.reply, 120)}"\n${why ? `(dekho: ${why})` : ''}`.trim();
}

/**
 * Build the catch-up digest of everything not yet reported.
 * Returns { text, ids, count }.
 */
export function buildDigest(store, config) {
  const pending = store.pendingEvents().sort((a, b) => a.at - b.at);
  if (!pending.length) {
    return { text: 'koi naya message nahi hai yaar', ids: [], count: 0 };
  }

  const lines = [`aaj ke messages (${pending.length}) — jab tum so rahe the`, ''];
  pending.forEach((event, index) => {
    const who = event.name ? `${event.name} (+${event.waId})` : `+${event.waId}`;
    lines.push(`${index + 1}. ${who} — ${formatTime(event.at, config.timezone)}`);
    lines.push(`   kya chaha: "${trim(event.inbound, 180)}"`);
    lines.push(`   jawab: "${trim(event.reply, 180)}"`);
    if (event.delivered === false) {
      lines.push('   ⚠️ ye jawab deliver nahi hua, dobara bhejna padega');
    }
    if (event.needsOwner) {
      const why = describeReasons(event.reasons.filter((reason) => !String(reason).startsWith('ai: ')));
      lines.push(`   ⚠️ tum khud dekh lo${why.length ? ` (${why.join(', ')})` : ''}`);
    }
    lines.push('');
  });

  const flagged = pending.filter((event) => event.needsOwner).length;
  if (flagged) lines.push(`${flagged} message(s) ko tumhara jawab chahiye.`);

  return { text: lines.join('\n').trim(), ids: pending.map((event) => event.id), count: pending.length };
}
