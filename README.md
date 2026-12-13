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
- Ready for Render's free plan: `render.yaml` blueprint, `/health` check, and a
  disk-backed queue so a cold start does not lose a message.

Guides: **[DEPLOY-RENDER.md](DEPLOY-RENDER.md)** (deploy, step by step) ·
**[SETUP-CHECKLIST.md](SETUP-CHECKLIST.md)** (the Meta steps only you can do).

```
incoming WhatsApp message
        |
  POST /webhook  (signature check)
        |
  queue.json     (message saved to disk first)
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
   writes each message to `data/queue.json`, then answers Meta with 200. The
   queue is processed after the response and replayed on the next start, so a
   restart or a slow cold start does not drop a message. Duplicate message ids
   are ignored, both in the queue and in the store.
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
   messages, last reply. The prompt includes that chat history.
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
lists what is missing. It returns 200 with no token, so Render and uptime pingers
can use it.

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

26 tests, all offline and with mocked WhatsApp/AI: signature check (valid /
wrong / missing), GET handshake, dedupe, ignore non-text, reply path, holding
replies for money and important contacts, blocked unsafe AI output, AI failure
fallback, owner rules, digest, prompt memory, trimming, the policy helpers, the
disk queue (persistence, dedupe, corrupt file, replay after restart), a corrupt
state file, and `/health` without any secret.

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
| **Render** free web service | Yes, no card | 512 MB RAM, 750 instance-hours/month, **sleeps after 15 min idle**, ~1 min cold start, **no persistent disk** | First test |
| **Old laptop / PC at home** + Cloudflare Tunnel (free) | Yes | Needs a machine that stays on and electricity | **Real use** — state survives, no sleep |
| **Old Android phone** with Termux | Yes | Battery/heat, same idea as the laptop | Real use if no PC |
| Vercel Hobby (serverless) | Yes, no card | No long-running server, no local disk, non-commercial only, needs code changes + external store | Not as written |
| Railway free | No (only $1/month credit after a 30-day trial) | Cannot run 24/7 | No |
| Koyeb free | Card + $29 hold | Scales to zero after 1 h idle | Not possible without a card |
| Fly.io | New accounts: 7-day trial only | — | No |
| Oracle Cloud Always Free VM | Card needed at signup | Always on | Not possible without a card |

Notes that matter:

- **Render sleeps.** A sleeping server delays messages. Meta retries the
  webhook, and this server queues each message to disk before answering, so the
  message is answered when the service wakes. A free uptime pinger (UptimeRobot,
  5-minute checks) keeps it awake, but one service already uses most of the 750
  hours, and the local `data/` folder is wiped on every restart or deploy. Use
  Render to try it; keep the real one at home if the memory matters.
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

## Deploy on Render (free)

`render.yaml` is the blueprint: one free web service, Node runtime, region
Singapore, `npm ci` + `npm start`, health check `/health`, auto-deploy from
`main`, and every secret marked `sync: false` so Render asks for it in the
dashboard instead of reading it from git.

Full click-by-click instructions, the env var list and troubleshooting are in
**[DEPLOY-RENDER.md](DEPLOY-RENDER.md)**. Short version:

1. Push to `github.com/omer266/wa-ai-agent` (check `.env` is not included).
2. Render → **New → Blueprint** → pick the repo → fill the secrets → **Apply**.
3. Copy `https://YOUR-URL.onrender.com` and use
   `https://YOUR-URL.onrender.com/webhook` in Meta → WhatsApp → Configuration.
4. Subscribe to the **messages** field, send a test message, check the logs for
   `[agent] replied`.

### The one big limitation: no disk on the free plan

Render's free plan gives the service a temporary filesystem. Every deploy,
restart or wake-from-sleep rebuild wipes `data/`. That removes the contact
memory, the not-yet-delivered digest, the contact rules, and any message that was
queued but not answered. The code is built for this: a missing or corrupt
`data/` file starts a clean state, never a crash. But lost messages cannot be
recovered.

What you gain by moving later to a paid Render instance with a small persistent
disk (mount it at `/data` and set `DATA_DIR=/data`), or to an always-on home
machine with a free Cloudflare Tunnel:

- contact memory and the digest survive restarts,
- no 15-minute sleep and no cold-start delay,
- no 750 instance-hour monthly limit,
- queued messages are never lost on a restart.

The code does not change. Only `DATA_DIR` and where it runs.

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
- On the free plan, `data/` is wiped on restart (see above). The queue protects
  an in-flight message on a crash or slow start, not a full instance rebuild.
- Cold start: one dependency and a lazy AI client, so boot is fast, but Render's
  free service still needs some seconds to wake.
