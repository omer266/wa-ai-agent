/**
 * AI layer. Groq (OpenAI-compatible) is primary, Gemini is the fallback.
 * Both are on free tiers. No SDK, only fetch.
 */

export function parseModelJson(text) {
  if (!text) return null;
  let body = String(text).trim();
  body = body.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(body.slice(start, end + 1));
  } catch {
    return null;
  }
}

const toBool = (value) => value === true || value === 'true' || value === 1;

async function readError(response) {
  try {
    const text = await response.text();
    return text.slice(0, 300);
  } catch {
    return '';
  }
}

export function createAI({ config, fetchImpl = globalThis.fetch, logger = console }) {
  const settings = config.ai;

  const hasKey = (provider) =>
    provider === 'groq' ? Boolean(settings.groq.apiKey) : provider === 'gemini' ? Boolean(settings.gemini.apiKey) : false;

  function providerOrder() {
    const chain = [...new Set([settings.provider, settings.fallback].filter(Boolean))];
    const ready = chain.filter(hasKey);
    return ready.length ? ready : chain;
  }

  async function callGroq({ system, user }) {
    const groq = settings.groq;
    if (!groq.apiKey) throw new Error('GROQ_API_KEY is not set');
    const body = {
      model: groq.model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      temperature: settings.temperature,
      max_tokens: settings.maxOutputTokens,
    };
    if (groq.reasoningEffort) body.reasoning_effort = groq.reasoningEffort;

    const response = await fetchImpl(`${groq.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${groq.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(settings.timeoutMs),
    });
    if (!response.ok) throw new Error(`groq ${response.status}: ${await readError(response)}`);
    const data = await response.json();
    return { text: data?.choices?.[0]?.message?.content || '', model: groq.model };
  }

  async function callGemini({ system, user }) {
    const gemini = settings.gemini;
    if (!gemini.apiKey) throw new Error('GEMINI_API_KEY is not set');
    const url = `${gemini.baseUrl}/models/${encodeURIComponent(gemini.model)}:generateContent`;
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': gemini.apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: {
          temperature: settings.temperature,
          maxOutputTokens: settings.maxOutputTokens,
          responseMimeType: 'application/json',
        },
      }),
      signal: AbortSignal.timeout(settings.timeoutMs),
    });
    if (!response.ok) throw new Error(`gemini ${response.status}: ${await readError(response)}`);
    const data = await response.json();
    const text = (data?.candidates?.[0]?.content?.parts || [])
      .map((part) => part.text || '')
      .join('')
      .trim();
    return { text, model: gemini.model };
  }

  /**
   * Ask the model for a plan + reply. Tries each configured provider once.
   * Returns { ok: false } when every provider fails, so the agent can send a
   * safe holding reply and flag the message for the owner.
   */
  async function think({ systemPrompt, userMessage, logger: log = logger }) {
    const errors = [];
    for (const provider of providerOrder()) {
      try {
        const result = provider === 'groq' ? await callGroq({ system: systemPrompt, user: userMessage }) : await callGemini({ system: systemPrompt, user: userMessage });
        const parsed = parseModelJson(result.text);
        if (!parsed || typeof parsed.reply !== 'string' || !parsed.reply.trim()) {
          errors.push(`${provider}: unparsable answer`);
          continue;
        }
        return {
          ok: true,
          provider,
          model: result.model,
          thought: String(parsed.thought || '').trim().slice(0, 400),
          reply: parsed.reply.trim(),
          needsOwner: toBool(parsed.needs_owner),
          reason: String(parsed.reason || '').trim().slice(0, 200),
          language: String(parsed.language || '').trim() || null,
        };
      } catch (error) {
        errors.push(`${provider}: ${error.message}`);
        log.warn?.(`[ai] ${provider} failed: ${error.message}`);
      }
    }
    return { ok: false, error: errors.join(' | ') || 'no AI provider configured' };
  }

  return { think, providerOrder, hasKey };
}
