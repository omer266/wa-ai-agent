/**
 * Hard rules. These run in code, not only in the prompt.
 */

const SIGNAL_PATTERNS = {
  // money / payments: the agent must never handle these
  money:
    /\b(pais[ae]|paise|rupay|rupees|rs\.?|loan|udhaar|udhar|qarz|borrow|payment|pay|bank|iban|account number|transfer|invoice|refund|salary|tankhwah|fees?|price|rate|discount|deal|bill)\b/i,
  // personal data the agent must never share or collect
  personal_data:
    /\b(otp|code|password|passcode|pin|address|pata|location|live location|cnic|id card|passport|card number|bank details|ghar ka pata)\b/i,
  // anything that sounds like a commitment
  commitment:
    /\b(promise|guarantee|confirm kar|pakka|100%|deliver kar dunga|book kar|commit)\b/i,
  urgent:
    /\b(urgent|emergency|abhi|jaldi|foran|asap|turant|please call|call karo|call me|hospital|accident|help me|bachao|stuck)\b/i,
  emotional:
    /\b(sad|udaas|depress|tension|pareshan|ro raha|ro rahi|rona|alone|akela|mar jaunga|suicide|mayyat|death|died|passed away|breakup)\b/i,
};

export function detectSignals(text = '') {
  const signals = {};
  for (const [key, pattern] of Object.entries(SIGNAL_PATTERNS)) {
    signals[key] = pattern.test(String(text));
  }
  return signals;
}

export function isImportantContact(waId, importantContacts = []) {
  const id = String(waId || '');
  return importantContacts.includes(id);
}

/**
 * Decide what to do with an inbound message before the AI runs.
 * Returns action: "ignore" | "escalate" | "reply".
 */
export function classifyInbound({ text, waId, importantContacts = [], rule = null }) {
  if (rule?.neverReply) {
    return { action: 'ignore', reasons: ['rule_never_reply'], signals: {} };
  }
  const signals = detectSignals(text);
  const reasons = [];
  if (isImportantContact(waId, importantContacts)) reasons.push('important_contact');
  for (const [key, hit] of Object.entries(signals)) {
    if (hit) reasons.push(key);
  }
  return {
    action: reasons.length ? 'escalate' : 'reply',
    reasons,
    signals,
  };
}

/** Keep every reply short, plain and WhatsApp-safe. */
export function sanitizeReply(text, { maxChars = 320, maxLines = 3 } = {}) {
  let out = String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_`#>]/g, '')
    .replace(/^\s*[-•]\s*/gm, '')
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, Math.max(1, maxLines))
    .join('\n')
    .trim();

  if (out.length > maxChars) {
    const cut = out.slice(0, maxChars);
    const lastSpace = cut.lastIndexOf(' ');
    out = `${(lastSpace > 40 ? cut.slice(0, lastSpace) : cut).trim()}…`;
  }
  return out;
}

const UNSAFE_OUTPUT = [
  /\b(i|main|mai|mein)\s+(promise|guarantee)\b/i,
  /\b(paise|paisa|payment|transfer|refund|loan)\s+(kar|karta|bhej|bhejta|de|deta|dunga|dungi|karunga|karungi)\b/i,
  /\b(account|bank)\s+(number|detail)/i,
  /\b(otp|cnic|password|passcode|pin)\b/i,
  /\b(mera address|my address|ghar ka pata|live location)\b/i,
];

/** True when the generated reply breaks a hard rule. */
export function violatesSafety(text = '') {
  return UNSAFE_OUTPUT.some((pattern) => pattern.test(String(text)));
}

/** Plain-English reason list for the owner digest. */
export function describeReasons(reasons = []) {
  const labels = {
    important_contact: 'important contact',
    money: 'money / payment',
    personal_data: 'personal data',
    commitment: 'commitment',
    urgent: 'urgent',
    emotional: 'emotional',
    rule_never_reply: 'rule: never reply',
    rule_always_reply: 'rule: fixed reply',
    needs_you: 'needs your answer',
    send_failed: 'reply not delivered',
    ai_failed: 'ai failed',
    ai_unsafe: 'ai reply blocked',
    ai_unsure: 'ai unsure',
    unclear: 'unclear message',
  };
  return reasons.map((reason) => labels[reason] || reason);
}
