# Deploy on Vercel Hobby (free, no card) — step by step

Follow this in order. Do not skip steps. You need about 30–40 minutes.

You will end with:

- the code on GitHub: `omer266/wa-ai-agent`,
- a free Vercel project at `https://SOMETHING.vercel.app`,
- Meta sending WhatsApp messages to it,
- the agent replying to people in your voice.

**No bank card is needed.** Vercel Hobby is free. Two things to know first:

- Hobby is for **personal, non-commercial use**. A real business must move to a
  paid Vercel plan or an always-on machine later.
- A Vercel function has **no disk**. Contact memory, per-contact rules and the
  pending digest live in memory and reset when the function instance goes away.
  Replies and the digest still work; only the history can disappear. See
  "What Vercel cannot keep" at the end.

If the Meta side is not ready (business account, app, WhatsApp product, phone
number), do `SETUP-CHECKLIST.md` first. You can do Vercel first: Meta needs the
Vercel URL, so come back to Meta at step 18.

---

## Part A — What you need before you start

1. A GitHub account: `omer266`.
2. A Vercel account. You will create it with GitHub. No card.
3. A Meta app with the **WhatsApp** product and your new number registered.
4. These values ready (from Meta and the two AI consoles):
   - WhatsApp **verify token** — you invent this string,
   - WhatsApp **App Secret**,
   - WhatsApp **permanent access token**,
   - WhatsApp **Phone number ID**,
   - your own WhatsApp number (for the digest),
   - a **Groq API key** (free) and a **Gemini API key** (free),
   - an **admin token** — you invent this string.

All of these go into Vercel as environment variables. Never put them in the code
and never put them in a git commit.

---

## Part B — Put the code on GitHub

The repository already exists and is private:
`https://github.com/omer266/wa-ai-agent`, branch `main`.

If you change a file, commit and push it again:

```bash
git add .
git commit -m "update"
git push
```

Before you push, check that `.env` is not included:

```bash
git check-ignore .env
```

`.env` must appear in the output. If it does not, stop: `.gitignore` must
contain `.env`.

---

## Part C — Create the free Vercel account

5. Open <https://vercel.com> → **Sign Up**.
6. Choose **Continue with GitHub**, log in as `omer266`, and click
   **Authorize Vercel**.
7. Choose the **Hobby** plan. Do **not** add a payment method. Vercel does not
   ask for one on Hobby.

---

## Part D — Import the project

8. In the Vercel dashboard click **Add New…** → **Project**.
9. Under **Import Git Repository** find `omer266/wa-ai-agent`.
   - If you do not see it, click **Adjust GitHub App Permissions** → give Vercel
     access to that one repository → come back.
10. On the import screen:
    - **Project Name**: `wa-ai-agent` (or any name you like; it becomes part of
      the URL),
    - **Framework Preset**: **Other**,
    - **Root Directory**: leave empty,
    - **Build and Output Settings**: leave the defaults. There is no build step.
      Vercel finds `api/index.js` and `vercel.json` by itself.
11. Open **Environment Variables** on the same screen and add every value below.
    Use **Add another** for each one.

    | Variable | What to put | Where to get it |
    | --- | --- | --- |
    | `WHATSAPP_VERIFY_TOKEN` | a long random string you invent (letters and numbers) | nowhere. You make it. Use the same value in Meta. |
    | `WHATSAPP_APP_SECRET` | App secret | Meta app → **App settings → Basic → App secret** |
    | `WHATSAPP_TOKEN` | permanent access token | Meta app → Business settings → **Users → System users** → your user → **Generate token** |
    | `WHATSAPP_PHONE_NUMBER_ID` | a long number (not a phone number) | Meta app → **WhatsApp → API Setup → Phone number ID** |
    | `OWNER_WA_NUMBER` | your own WhatsApp number, digits only, country code first, no `+` | your phone, e.g. `923001234567` |
    | `ADMIN_TOKEN` | another long random string you invent | nowhere. You make it. Keep it private. |
    | `GROQ_API_KEY` | Groq key (`gsk_...`) | <https://console.groq.com/keys> → Create API Key |
    | `GEMINI_API_KEY` | Gemini key | <https://aistudio.google.com/apikey> → Create API key |
    | `IMPORTANT_CONTACTS` | optional: comma separated numbers that always get a holding reply | your choice. Can be empty. |
    | `OWNER_NAME` | `Ibrahim Umer` | your name |

    Everything else has a safe default in `src/config.js`. You do not need to add
    `PORT`, `DATA_DIR`, `NODE_ENV`, the AI model names, or `SAFE_HOLDING_REPLY`.

    Vercel adds `VERCEL=1` itself. The code sees it and switches to memory mode
    and a 20-second AI timeout. Do not set it by hand.

12. Click **Deploy**. The first deploy takes about a minute. Wait for
    **Congratulations**.

---

## Part E — Check the server, then connect Meta

13. Copy your public URL. It looks like `https://wa-ai-agent.vercel.app`.
14. Open `https://YOUR-URL.vercel.app/health` in a browser.
    - You should see JSON with `"ok":true`.
    - `"problems": []` means every value is set.
    - `"serverless":true` and `"stateStore":"memory"` are correct on Vercel.
    - `"warnings"` explains that memory does not survive a restart.
    - If a value is missing, open **Settings → Environment Variables**, add it,
      then **Deployments → ⋯ → Redeploy**.
15. In the Meta app: **WhatsApp → Configuration → Webhook → Edit**.
    - **Callback URL**: `https://YOUR-URL.vercel.app/webhook`
      (the `/webhook` part is required)
    - **Verify token**: exactly the `WHATSAPP_VERIFY_TOKEN` value, no spaces.
    - Click **Verify and save**. Meta sends a GET request; the logs show
      `[webhook] verified by Meta`.
16. On the same page, **Webhook fields → Manage** → tick **messages** →
    **Subscribe**. Without this, Meta accepts the URL but sends no messages.
17. In **WhatsApp → API Setup**, make sure your own WhatsApp number is in the
    **To** field as a test recipient and verified with the code (development mode
    allows up to 5 recipients).
18. Send a WhatsApp message from your phone to the **bot number**.
    Then:
    - your phone gets a short reply,
    - open **Vercel → your project → Logs** (or **Deployments → the newest →
      Functions**). The log shows `[agent] replied ...`,
    - `https://YOUR-URL.vercel.app/admin/digest?token=YOUR_ADMIN_TOKEN` shows who
      wrote, what they wanted and what was answered.
19. Done. Send a second message to confirm that replies are fast. A warm
    function answers in a few seconds; the first request after a quiet period
    needs a cold start.

---

## Part F — Day to day

- **Change the personality:** edit `src/persona.js` on GitHub (pencil icon →
  commit) → Vercel deploys by itself.
- **Change a setting:** Vercel → **Settings → Environment Variables** → edit →
  **Deployments → Redeploy**.
- **See what happened:** Vercel → **Logs**. The last lines say who was answered.
- **See the digest:** open `/admin/digest?token=ADMIN_TOKEN` in a browser, or
  text `digest` to the bot number from your own phone.
- **Correct one contact:** `POST /admin/rules` with your admin token. Example:

  ```bash
  curl -X POST https://YOUR-URL.vercel.app/admin/rules \
    -H 'x-admin-token: YOUR_ADMIN_TOKEN' -H 'content-type: application/json' \
    -d '{"waId":"923001234567","alwaysReply":"han bhai, shaam ko call karta hun"}'
  ```

  Remember: on Vercel a rule lives in memory only. It is gone after a cold start.

---

## How a message is handled on Vercel (and why)

1. Meta sends `POST /webhook`.
2. The code checks the `X-Hub-Signature-256` signature on the raw body. A bad or
   missing signature gets 401 and nothing happens.
3. The message goes into an in-memory queue.
4. The answer to Meta: immediately, 200, when the host provides `waitUntil`;
   otherwise after the reply is sent. No disk is used in either case.
5. The AI call and the WhatsApp send happen inside the same function call:
   - `waitUntil` is used when the function host provides it, so the 200 stays
     fast and the function keeps running until the reply is sent;
   - if not, the code sends the reply first and gives Meta the 200 after that.
6. The AI call is capped at 20 seconds. If the model fails or is slow, the safe
   holding reply goes out and the message is flagged for Ibrahim in the digest.

Why this choice: a serverless function has no disk and can be stopped after the
response. Synchronous work inside the request, with a hard cap on the AI call, is
the simplest way to never lose a reply and never need a database. The cost is
that a slow AI makes Meta wait a few seconds, and Meta may retry. Retries are
safe: duplicate message ids are ignored.

---

## Part G — Troubleshooting

**1. "Webhook verification failed" in Meta.**
- Is `https://YOUR-URL.vercel.app/health` opening in your browser?
- Is the URL exactly `https://YOUR-URL.vercel.app/webhook`, with `https` and no
  trailing slash?
- Is the verify token identical in Meta and in `WHATSAPP_VERIFY_TOKEN`?
  Copy-paste it; do not retype.
- Look at Vercel logs. `[webhook] verification failed` means the token differs.
  No log line at all means the request never reached the function (wrong URL).
- After you change an environment variable, redeploy. Old values stay until then.

**2. 401 and no reply.**
- `[webhook] rejected: bad or missing X-Hub-Signature-256` means
  `WHATSAPP_APP_SECRET` is wrong. Copy the App Secret again from
  **App settings → Basic**.
- Never set `ALLOW_UNSIGNED_WEBHOOK=true` in production.

**3. The agent always replies "abhi thoda busy hun yaar…".**
That is the safe holding line: the AI could not answer, or the message was
flagged (money, personal data, important contact, urgent, emotional).
- Open `/health`. If `problems` mentions `GROQ_API_KEY is empty`, add the key and
  redeploy.
- Vercel logs show `[ai] groq failed: 401` when the key is wrong or deleted.
- `429` means you hit the free limit. Keep `GEMINI_API_KEY` set so the fallback
  works.

**4. Messages arrive at Meta but nothing reaches Vercel.**
- The Meta app is in **Development mode**: only numbers added as test recipients
  can message the bot.
- The **messages** webhook field is not subscribed (step 16).
- The wrong app or the wrong WhatsApp Business Account is open.
- Check **API Setup** that the Phone number ID matches
  `WHATSAPP_PHONE_NUMBER_ID`.

**5. Replies fail with an error in the logs but the webhook works.**
- `WHATSAPP_TOKEN` expired. The 24-hour token from API Setup is for testing only;
  create the permanent System User token.
- `WHATSAPP_PHONE_NUMBER_ID` is the phone number, not the Phone number ID.
- The person messaged more than 24 hours ago. WhatsApp allows free-form replies
  only inside 24 hours of their last message.

**6. The deploy fails.**
- Read the first error line in the build log, not the last.
- `npm ci` needs `package-lock.json`. It is in the repo; do not delete it.
- Framework preset must be **Other**. A wrong preset tries to build a static site
  and fails.

**7. Memory and the digest reset.**
Expected. Vercel has no disk for a function. Not a bug. See below.

---

## What Vercel cannot keep

A Vercel function has **no writable disk**. This project therefore keeps state in
memory. The state lasts while the function instance stays warm (usually minutes,
sometimes longer), then it is gone. So:

- a reply is always sent (it does not need the store),
- the **pending digest** can be lost before Ibrahim reads it,
- **contact memory** (names, last messages) can reset,
- **per-contact rules** added through `/admin/rules` can reset.

If that is not acceptable, the same code runs unchanged on an always-on machine
(a laptop, a small VPS, an old Android phone) with `STATE_STORE=file`, or on a
paid plan with a real store. A Vercel KV or Upstash Redis backend can be added
later: `src/persistence.js` is the only file that needs a new implementation.

To keep the code on Vercel and still keep state, the smallest next step is
Upstash Redis (free tier) or Vercel KV: add one file in `src/persistence.js` with
`load()` and `save(state)`, and set `STATE_STORE=kv`. The rest of the code does
not change.

---

## Never share these values

`WHATSAPP_TOKEN`, `WHATSAPP_APP_SECRET`, `GROQ_API_KEY`, `GEMINI_API_KEY`,
`ADMIN_TOKEN`, `WHATSAPP_VERIFY_TOKEN`, the 6-digit two-step PIN, the GitHub
personal access token, and your Vercel account password.

If one leaks: delete it in the provider dashboard, make a new one, update Vercel,
redeploy. For the WhatsApp token, revoke it in Business settings first.

Safe to share: the `vercel.app` URL, the bot's phone number, and the names of the
environment variables. Never the values.
