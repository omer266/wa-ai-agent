# Ibrahim's WhatsApp AI agent

An auto-reply agent for a dedicated WhatsApp number. People message the number,
an AI reads the message and answers **as Ibrahim, in his voice**, and everything
he missed waits for him in a digest.

- Official **WhatsApp Cloud API** (Meta) only. No Baileys, no whatsapp-web.js, no
  personal-account automation. No ban risk from unofficial clients.
- Free AI: **Groq** (`openai/gpt-oss-120b`) with **Google Gemini** as fallback.
  Both have free API tiers and need no card. Change either with env vars.
- Runs with `npm install` and `npm start`. No native modules, no database server,
  one dependency (Express). Node is pinned to 24.22.1.
- Ready for **Vercel Hobby** (free, no card): one function in `api/index.js`, a
  `vercel.json`, the `/health` check, and a state backend that uses memory when
  there is no disk. The normal `npm start` listener stays for local runs.

Guide: **[DEPLOY-VERCEL.md](DEPLOY-VERCEL.md)** (deploy, step by step) ·
**[SETUP-CHECKLIST.md](SETUP-CHECKLIST.md)** (the Meta steps only you can do).
Render is not used: it asks for a card at sign-up (`DEPLOY-RENDER.md` is kept as
an old guide).

```
incoming WhatsApp message
        |
  POST /webhook  (signature check)
        |
  work queue     (file locally, memory on Vercel)
        |
  200 to Meta    (fast)
        |
  policy.js      (text only? money? personal data? important contact?)
        |
  agent.js  ---> ai.js (Groq, then Gemini) ---> short reply, his style
        |                                        |
        |                                        +--> whatsapp.js (Cloud API send)
        +--> store.js (contact memory + event log)
                    |
              digest.js (what he sees when he wakes up)
```

## What it does

1. **Webhook** – `GET /webhook` answers Meta's verification handshake.
   `POST /webhook` checks `X-Hub-Signature-256` against `WHATSAPP_APP_SECRET`,
   then queues each message. On a normal server the queue is `data/queue.json`:
   it is written before the 200, and replayed on the next start, so a restart
   does not drop a message. On Vercel there is no disk: the queue is memory, the
   200 goes out at once and the reply is finished in the same function call
   (`waitUntil` when the host provides it). Duplicate message ids are ignored in
   both places.
2. **Agent** – builds a system prompt from his persona, the contact's memory and
   the owner rules, asks the model for a short "thought" plus the reply, sends it.
3. **Hard rules in code** (not only in the prompt):
   - only text messages from real senders; groups, status, images, own messages
     are ignored;
   - money / payments, personal data (address, OTP, CNIC, bank), commitments,
     urgent or emotional messages, and contacts on `IMPORTANT_CONTACTS` are
     **never** answered freely: the sender gets a short holding line and Ibrahim
     gets a summary;
   - if the AI fails or is unsure, same holding line;
   - if the AI reply contains a money promise, personal data or an OTP, it is
     blocked and replaced;
   - replies are trimmed to `REPLY_MAX_LINES` lines and `REPLY_MAX_CHARS`
     characters.
4. **Memory** – `data/state.json`: per-contact name, first/last seen, last 10
   messages, last reply. The prompt includes that chat history. The store talks
   to a small backend (`src/persistence.js`): a JSON file, or memory when there
   is no disk. A Vercel KV or Upstash Redis backend would be one new file there.
5. **Digest** – `GET /admin/digest` (admin token) lists who messaged, what they
   wanted, what the agent replied, and which messages need his own answer.
   Texting `digest` from his own number sends the same digest to him and marks
   everything as seen. Any message from his number marks him "online" and sends
   the pending digest automatically.
6. **Corrections** – per-contact rules in `data/rules.json`, editable by hand or
   by `POST /admin/rules`. Fields: `alwaysReply`, `neverReply`, `note`, `name`.

## Quick start

```bash
npm install
cp .env.example .env
# fill in .env
npm start
```

The server starts without secrets and never crashes on bad config: `/health`
lists what is missing. It returns 200 with no token, so uptime pingers can use
it.

Local try-out with no WhatsApp and no AI key (fake model, dry run):

```bash
npm run simulate -- 923001234567 "yaar kal milte hain?"
```

It prints the webhook status, the reply and the digest. Data goes to a separate
`data/simulate-*` folder.

With `DRY_RUN=true` in `.env`, real webhooks are processed but replies are only
logged. You can also feed a fake message in dry-run mode:

```bash
curl -X POST localhost:3000/admin/simulate \
  -H 'x-admin-token: YOUR_ADMIN_TOKEN' -H 'content-type: application/json' \
  -d '{"from":"923001234567","name":"Ali","text":"kya kar rahe ho"}'
```

## Tests

```bash
npm test
```

27 tests, all offline and with mocked WhatsApp/AI: signature check (valid /
wrong / missing), GET handshake, dedupe, ignore non-text, reply path, holding
replies for money and important contacts, blocked unsafe AI output, AI failure
fallback, owner rules, digest, prompt memory, trimming, the policy helpers, the
disk queue (persistence, dedupe, corrupt file, replay after restart), a corrupt
state file, `/health` without any secret, and the Vercel entry `api/index.js`
answering `/health` and the webhook check with a memory store and no disk write.

## Configuration

All settings live in `.env` (see `.env.example`). Important ones:

| Variable | Meaning |
| --- | --- |
| `WHATSAPP_VERIFY_TOKEN` | You invent it. Must match the Meta dashboard. |
| `WHATSAPP_APP_SECRET` | App secret. Used for webhook signature checks. |
| `WHATSAPP_TOKEN` | Permanent System User token. |
| `WHATSAPP_PHONE_NUMBER_ID` | The **Phone number ID** from API Setup (not the phone number). |
| `OWNER_WA_NUMBER` | Ibrahim's own number, digits, with country code. |
| `IMPORTANT_CONTACTS` | Comma-separated numbers that always get a holding reply. |
| `AI_PROVIDER` / `AI_FALLBACK_PROVIDER` | `groq` and `gemini`. |
| `GROQ_MODEL` | Default `openai/gpt-oss-120b`. |
| `GEMINI_MODEL` | Default `gemini-3.8-flash`. |
| `SAFE_HOLDING_REPLY` | The safe line, default in his voice. |
| `ADMIN_TOKEN` | Long random string for `/admin/*`. |
| `DRY_RUN` | `true` = never send anything. |
| `OWNER_INSTANT_ALERTS` | Send a short alert (only inside the 24h window). |
| `SERVERLESS` / `STATE_STORE` | Set automatically on Vercel. `memory` = no disk. |

Personality lives in `src/persona.js`: style, hard rules, examples. Keep the
style block short — the limits in `policy.js` and `config.js` are what really
enforce it.

### Admin endpoints

The `/admin/*` routes need `x-admin-token` (or `?token=`). `/health` needs none.

| Endpoint | What |
| --- | --- |
| `GET /health` | No token. Status, uptime, missing config, queue size, pending messages. |
| `GET /admin/digest` | Preview digest. Add `?deliver=1` to send it and mark seen. |
| `GET /admin/contacts` | Known people, last message, rule. |
| `GET /admin/rules` | All contact rules. |
| `POST /admin/rules` | `{"waId":"92300...","alwaysReply":"han yaar, main call karta hun","note":"cousin"}` |
| `DELETE /admin/rules/:waId` | Remove a rule. |
| `POST /admin/simulate` | Fake inbound message, dry-run only. |

Example correction:

```bash
curl -X POST https://YOUR-HOST/admin/rules \
  -H 'x-admin-token: YOUR_ADMIN_TOKEN' -H 'content-type: application/json' \
  -d '{"waId":"923001234567","alwaysReply":"han bhai, shaam ko call karta hun","neverReply":false,"note":"close friend, casual"}'
```

`neverReply: true` makes the agent stay silent for that contact (it is still
logged in the digest).

---

## Meta side: exact steps Ibrahim must do

Do this in order. Nothing here is done by the code, and no token belongs in the
repository.

1. **Get a fresh SIM number** that can receive one SMS. Do not use your personal
   WhatsApp number — a number on the Cloud API cannot stay in the normal app.
2. Open <https://business.facebook.com> and create a **Business portfolio** if
   you do not have one (free).
3. Open <https://developers.facebook.com/apps> → **Create app** → use case
   "Other" → app type **Business**. Give it any name.
4. In the app dashboard, add the product **WhatsApp** → **Set up**. Meta creates
   a WhatsApp Business Account (WABA) and gives you a free test number.
5. **Register your new number:** WhatsApp → **API Setup** → *Add phone number*.
   Enter the number, verify it with the SMS/voice code, choose a display name,
   and set the 6-digit two-step PIN it asks for. Save that PIN.
   (Meta may review the display name; that is normal.)
6. **Get a permanent token:** Business settings → **Users → System users** →
   *Add* → name it, role *Admin*. Then *Add assets*: your app and your WABA,
   with full control. Click **Generate new token**, pick your app, tick
   `whatsapp_business_messaging` and `whatsapp_business_management`, generate,
   and copy it into `WHATSAPP_TOKEN`.
   For a quick test the temporary 24-hour token from *API Setup* also works.
7. Copy the **Phone number ID** from *API Setup* into `WHATSAPP_PHONE_NUMBER_ID`.
   (Not the phone number itself.)
8. Copy **App settings → Basic → App secret** into `WHATSAPP_APP_SECRET`.
9. Pick a long random string, put it in `WHATSAPP_VERIFY_TOKEN`, and set
   `ADMIN_TOKEN` to another long random string and `OWNER_WA_NUMBER` to your own
   number in international format without `+`.
10. Run the server on a public HTTPS URL (see hosting below). Then in
    WhatsApp → **Configuration**:
    - *Callback URL*: `https://YOUR-HOST/webhook`
    - *Verify token*: exactly `WHATSAPP_VERIFY_TOKEN`
    - click **Verify and save** (the server must be running),
    - then **Manage** the webhook subscription and subscribe to the
      **messages** field.
11. In *API Setup*, add your own WhatsApp number as a recipient (the test number
    can message up to 5 verified recipients), then send a message to the bot
    number. Watch the server log: you should see `[agent] replied ...`.
12. When it works, switch the app to **Live** mode if Meta asks for it (this may
    need a privacy policy URL). Until then the test number only reaches the
    5 verified recipients.

If step 10 fails with "couldn't verify", the usual causes are: server not
running, wrong path (`/webhook`), or the verify token does not match.

## Free hosting: the honest picture

Everything below was checked in December 2026. Free tiers change — check the
provider page before you commit.

| Option | Free? | Limits | Good for |
| --- | --- | --- | --- |
| **Vercel Hobby** (serverless) | Yes, no card | 60 s max per function, **no disk** (state in memory), **personal, non-commercial use only** | **Start here** |
| Render free web service | No: asks for a card at sign-up (2026) | 512 MB RAM, sleeps after 15 min, no persistent disk | Not available without a card |
| **Old laptop / PC at home** + Cloudflare Tunnel (free) | Yes | Needs a machine that stays on and electricity | **Real use** — state survives, no sleep |
| **Old Android phone** with Termux | Yes | Battery/heat, same idea as the laptop | Real use if no PC |
| Railway free | No (only $1/month credit after a 30-day trial) | Cannot run 24/7 | No |
| Koyeb free | Card + $29 hold | Scales to zero after 1 h idle | Not possible without a card |
| Fly.io | New accounts: 7-day trial only | — | No |
| Oracle Cloud Always Free VM | Card needed at signup | Always on | Not possible without a card |

Notes that matter:

- **Vercel cold starts.** A function is created on demand. The first request
  after a quiet period takes a few seconds; after that replies are fast. Meta may
  retry a slow webhook, and duplicate message ids are ignored, so a retry never
  doubles a reply.
- **A Vercel function has no disk.** Contact memory, per-contact rules and the
  pending digest live in memory and reset when the instance stops. Replies and
  `/admin/digest` keep working. See below for what to do if the memory matters.
- **WhatsApp itself is no longer fully free forever.** Since 1 October 2026 Meta
  gives **1,000 free service messages per month per business number** (messages
  inside the 24-hour window that the customer opened). After that Meta charges
  and wants a payment method on file. The agent only replies inside that window,
  so a personal number with normal traffic stays under 1,000. A card becomes
  unavoidable only if the volume passes it.
- **The digest needs a 24-hour window too.** WhatsApp only allows a free-form
  message to Ibrahim if *he* messaged the bot number in the last 24 hours. The
  agent handles this: if the window is closed, the digest waits and is sent the
  next time he messages, and `GET /admin/digest` always works over HTTPS.
- **AI free tiers.** Groq: no card, about 1,000 requests/day, 8,000 tokens/min,
  200,000 tokens/day, 30 requests/min on free models. Gemini: free models such
  as `gemini-3.8-flash`, no card, lower daily request counts, and **free-tier
  prompts may be used by Google to improve its products**. If privacy matters
  more than cost, use Groq only (`AI_FALLBACK_PROVIDER=`), or switch the Gemini
  key to a paid project later.
- Model ids change. If you see a 404 model error, check the provider's model
  list and update `GROQ_MODEL` / `GEMINI_MODEL`.

## Deploy on Vercel Hobby (free, no card)

`api/index.js` exports the Express app, `vercel.json` sends every path to it and
caps the function at 60 seconds. No listener and no `PORT` there; `npm start`
still starts the normal server locally.

Full click-by-click instructions, the env var list and troubleshooting are in
**[DEPLOY-VERCEL.md](DEPLOY-VERCEL.md)**. Short version:

1. Push to `github.com/omer266/wa-ai-agent` (check `.env` is not included).
2. <https://vercel.com> → **Sign Up** with GitHub (Hobby, no card) →
   **Add New… → Project** → import the repo → framework preset **Other**.
3. Add the environment variables, click **Deploy**.
4. Copy `https://YOUR-URL.vercel.app` and use
   `https://YOUR-URL.vercel.app/webhook` in Meta → WhatsApp → Configuration.
5. Subscribe to the **messages** field, send a test message, check
   **Deployments → Functions** logs for `[agent] replied`.

**Honest note:** Vercel Hobby is for personal, non-commercial use. A real
business should move to a paid plan or an always-on machine later.

### The one big limitation: no disk on the free plan

A Vercel function gets no writable disk. This project therefore keeps state in
memory (`STATE_STORE=memory`, picked automatically from `VERCEL=1`). The state
lasts while the function instance is warm, then it is gone. So:

- a reply is always sent, because it does not need the store,
- the **pending digest** can be lost before Ibrahim reads it,
- **contact memory** and **contact rules** can reset.

Nothing crashes when the store is empty: a missing state starts clean.

What you gain by moving to an always-on machine (a laptop, a small VPS, an old
Android phone) with `STATE_STORE=file`:

- contact memory and the digest survive restarts,
- no cold start,
- the queue on disk protects a message during a deploy.

The code does not change. Only `STATE_STORE` and where it runs. A later step can
add Vercel KV or Upstash Redis instead: `src/persistence.js` is the one file to
extend, and the rest of the code does not change.

## Security notes

- Every webhook POST is signature-checked. Unsigned requests get 401.
- No secrets in code or in git; `.env` is ignored and `data/*.json` holds only
  chat metadata.
- `ALLOW_UNSIGNED_WEBHOOK=true` is for local curl tests only. Never in production.
- Admin endpoints are token-protected and serve personal messages: use HTTPS and
  a long random `ADMIN_TOKEN`.
- The agent never forwards OTPs, addresses, bank details, and never promises
  money. It tells people honestly that Ibrahim is away if they ask if it is a bot.

## Limits / known gaps

- Text only. Images, voice notes and documents are ignored (and not in the
  digest, beyond being dropped).
- No template messages, so nothing can be *started* by the bot outside the 24h
  window. The digest therefore waits for Ibrahim's next message.
- One WhatsApp number per process. Multi-number support would need a store key
  per phone number id.
- Memory is a JSON file, not a database. Fine for one number, not for a team.
- On Vercel, state is memory only (see above). The queue there protects nothing
  across requests; the reply is finished inside the same request instead.
- Cold start: one dependency and a lazy AI client, so boot is fast, but a Vercel
  function still needs a few seconds to start after a quiet period.
