# Deploy on Render (free plan) — step by step

> **Do not use this guide any more.** Render now asks for a bank card at
> sign-up, and the owner has no card. Use **[DEPLOY-VERCEL.md](DEPLOY-VERCEL.md)**
> instead: Vercel Hobby is free, needs no card, and this repository is ready for
> it. This page is kept only as a record.
>
> The `render.yaml` blueprint still works if Render is an option for you later.
> You will also need a small code change: Render gives a temp disk, so the state
> store uses `STATE_STORE=file` there, which is already the default.

Follow this in order. Do not skip steps. You need about 30–40 minutes.

You will end with:

- a private GitHub repo with this code,
- a free Render web service at `https://SOMETHING.onrender.com`,
- Meta sending WhatsApp messages to it,
- the agent replying to people in your voice.

**Free plan rules:** no bank card, no paid add-ons, no database, no disk.
The service sleeps after about 15 minutes without traffic. That is expected.

If you have not set up the Meta side yet (business account, app, WhatsApp
product, phone number), read `SETUP-CHECKLIST.md` first. You can do Render first:
the Meta webhook needs the Render URL, so come back to Meta at Part E.

---

## Part A — What you need before you start

1. A GitHub account: `omer266`.
2. A Render account. You will create it with GitHub. No card.
3. A Meta app with the **WhatsApp** product and your new number registered.
4. These values ready (from Meta and the two AI consoles):
   - WhatsApp **verify token** — you invent this string,
   - WhatsApp **App Secret**,
   - WhatsApp **permanent access token**,
   - WhatsApp **Phone number ID**,
   - your own WhatsApp number (for the digest),
   - a **Groq API key** (free) and a **Gemini API key** (free),
   - an **admin token** — you invent this string.

All of these go into Render as environment variables. Never put them in the code
and never put them in a git commit.

---

## Part B — Put the code on GitHub

Open a terminal in this project folder and run each line.

1. Check that your secrets are not going to be uploaded:

   ```bash
   ls -a
   git check-ignore .env
   ```

   `.env` must appear in the output of `git check-ignore`. If it does not, stop:
   `.gitignore` must contain `.env`.

2. Start the repository and make the first commit:

   ```bash
   git init
   git add .
   git commit -m "whatsapp ai agent"
   git branch -M main
   ```

3. Create an **empty** repository on GitHub: open <https://github.com/new>,
   owner `omer266`, name `wa-ai-agent`, visibility **Private**.
   Do **not** tick "Add a README file", `.gitignore` or a license.

4. Connect and push:

   ```bash
   git remote add origin https://github.com/omer266/wa-ai-agent.git
   git push -u origin main
   ```

   If Git asks for a password, GitHub wants a **personal access token**, not your
   account password:
   GitHub → Settings → Developer settings → Personal access tokens →
   Tokens (classic) → Generate new token → tick `repo` → copy it once and paste
   it as the password. Treat that token like a password. Do not share it.

5. Open `https://github.com/omer266/wa-ai-agent` and check: you see `src/`,
   `render.yaml`, `package.json`, and you do **not** see `.env` or `data/`.

If the project is already a git repo with a remote, just commit and push.

---

## Part C — Create the free Render account

6. Open <https://render.com> → **Get Started** → **GitHub**.
7. Click **Authorize Render** and log in with the GitHub account `omer266`.
   Choose the **Free** plan if Render asks. Do not add a payment method.

---

## Part D — Deploy with the Blueprint

8. In the Render dashboard click **New +** → **Blueprint**.
9. Connect GitHub if asked, then pick the repository **`omer266/wa-ai-agent`**
   and branch **main**. Click **Connect**.
10. Render reads `render.yaml` and shows one service:
    - type: web, name: `ibrahim-wa-ai-agent`
    - runtime: Node, plan: **free**, region: **Singapore**
    - build: `npm ci`, start: `npm start`, health check: `/health`
    - no database, no disk, no paid add-on.

    If Render says the service name is taken, edit the **name** field on screen
    (for example `ibrahim-wa-agent-omer`). Everything else stays the same.

11. Render now asks for the values of the variables marked as secret. Fill them
    in. You can also add or change them later in **Environment**.

    | Variable | What to put | Where to get it |
    | --- | --- | --- |
    | `WHATSAPP_VERIFY_TOKEN` | a long random string you invent (letters and numbers) | nowhere. You make it. Use the same value in Meta. |
    | `WHATSAPP_APP_SECRET` | App secret | Meta app → **App settings → Basic → App secret** |
    | `WHATSAPP_TOKEN` | permanent access token | Meta app → Business settings → **Users → System users** → your user → **Generate token** (see checklist) |
    | `WHATSAPP_PHONE_NUMBER_ID` | a long number (not a phone number) | Meta app → **WhatsApp → API Setup → Phone number ID** |
    | `OWNER_WA_NUMBER` | your own WhatsApp number, digits only, country code first, no `+` | your phone, e.g. `923001234567` |
    | `ADMIN_TOKEN` | another long random string you invent | nowhere. You make it. Keep it private. |
    | `GROQ_API_KEY` | Groq key (`gsk_...`) | <https://console.groq.com/keys> → Create API Key |
    | `GEMINI_API_KEY` | Gemini key | <https://aistudio.google.com/apikey> → Create API key |
    | `IMPORTANT_CONTACTS` | optional: comma separated numbers that always get a holding reply | your choice. Can be empty. |

    The other variables already have values in `render.yaml`. Do not change them
    on the first deploy.

12. Click **Apply** / **Create Web Service**. Render builds and starts it.
    First build takes about 2–3 minutes. Wait until the status is **Live**.
13. Open the **Logs** tab. You should see:

    ```
    whatsapp agent listening on http://0.0.0.0:10000
    webhook path: /webhook   health: /health
    ```

    Render sets `PORT` itself. The server reads `process.env.PORT`, so do not set
    `PORT` in the dashboard.

---

## Part E — Check the server, then connect Meta

14. Copy your public URL from the top of the Render page:
    `https://ibrahim-wa-ai-agent.onrender.com` (the exact name is on your page).
15. Open `https://YOUR-URL.onrender.com/health` in a browser.
    - First visit after a sleep can take up to about a minute.
    - You should see JSON with `"ok":true`.
    - `"problems": []` means every value is set.
    - If a value is missing, go to **Environment**, fix it, save. Render restarts.

16. In the Meta app: **WhatsApp → Configuration → Webhook → Edit**.
    - **Callback URL**: `https://YOUR-URL.onrender.com/webhook`
      (the `/webhook` part is required)
    - **Verify token**: exactly the `WHATSAPP_VERIFY_TOKEN` value, no spaces.
    - Click **Verify and save**. Meta sends a GET request; the logs show
      `[webhook] verified by Meta`.
17. On the same page, **Webhook fields → Manage** → tick **messages** → **Subscribe**.
    Without this, Meta accepts the URL but sends no messages.
18. In **WhatsApp → API Setup**, make sure your own WhatsApp number is in the
    **To** field as a test recipient and verified with the code (development mode
    allows up to 5 recipients).
19. Send a WhatsApp message from your phone to the **bot number**.
    Wait up to 60 seconds on the free plan (cold start). Then:
    - your phone gets a short reply,
    - Render **Logs** shows `[agent] replied ...`,
    - `https://YOUR-URL.onrender.com/admin/digest?token=YOUR_ADMIN_TOKEN`
      shows who wrote, what they wanted and what was answered.

20. Done. The agent is live. Send a second message to confirm that the cold
    start is over and replies are fast.

---

## Part F — Day to day

- **Change the personality:** edit `src/persona.js` on GitHub (pencil icon →
  commit) → Render auto-deploys.
- **Change a setting:** Render → Environment → edit → save → automatic restart.
- **See what happened:** Render → Logs. The last lines say who was answered.
- **See the digest:** open `/admin/digest?token=ADMIN_TOKEN` in a browser, or
  text `digest` to the bot number from your own phone.
- **Correct one contact:** `POST /admin/rules` with your admin token. Example:

  ```bash
  curl -X POST https://YOUR-URL.onrender.com/admin/rules \
    -H 'x-admin-token: YOUR_ADMIN_TOKEN' -H 'content-type: application/json' \
    -d '{"waId":"923001234567","alwaysReply":"han bhai, shaam ko call karta hun"}'
  ```

- **Free hours:** the free plan gives 750 instance hours per workspace per
  month. One always-on service would use about 730, so keep only this service.
- **Sleeping:** after about 15 idle minutes the service sleeps. The next request
  wakes it in roughly 30–60 seconds. Meta retries the webhook, and this server
  saves each message to its queue before answering, so a message that lands
  during a cold start is still answered.

### The one big limitation: no disk on the free plan

Render's free plan gives the service a **temporary filesystem**. On every deploy,
restart or wake-from-sleep rebuild, the `data/` folder is wiped. That removes:

- contact memory (names, last messages),
- pending digest entries that were not delivered yet,
- per-contact rules created through the admin endpoint,
- any queued message that arrived just before the service stopped.

The server is built for this: a missing or broken `data/` file starts a clean
state and never crashes. But nothing can restore lost messages. On a busy day,
check the digest before you sleep.

You gain all of this back by moving to a paid Render instance with a small
**persistent disk** (a few dollars a month, needs a card), or by running the same
code on an always-on machine at home with a free Cloudflare Tunnel — a laptop or
an old Android phone. There you also lose the 750-hour limit and the cold start.

---

## Part G — Troubleshooting

**1. "Webhook verification failed" in Meta.**
- Is the service **Live** and is `/health` opening in your browser?
- Is the URL exactly `https://YOUR-URL/webhook` with `https` and no trailing slash?
- Is the verify token identical in Meta and in `WHATSAPP_VERIFY_TOKEN`?
  Copy-paste it; do not retype.
- Look at Render logs. `[webhook] verification failed` means the token differs.
  No log line at all means the request never reached this server (wrong URL).
- A sleeping free service can time out the first try. Open `/health` first, then
  click Verify again.

**2. 401 / 403 and no reply.**
- `[webhook] rejected: bad or missing X-Hub-Signature-256` in the logs means
  `WHATSAPP_APP_SECRET` is wrong. Copy the App Secret again from
  **App settings → Basic** and save the env var. Do not use the token here.
- A 403 on the GET request means the verify token does not match.
- Never set `ALLOW_UNSIGNED_WEBHOOK=true` in production.

**3. The agent always replies "abhi thoda busy hun yaar…".**
That is the safe holding line. It appears when the AI cannot answer or when the
message is flagged (money, personal data, important contact, urgent).
- Open `/health`. If `problems` mentions `GROQ_API_KEY is empty`, add the key.
- If the logs say `[ai] groq failed: 401`, the key is wrong or deleted.
- If the logs say `429`, you hit the free limit. Add `GEMINI_API_KEY` so the
  fallback works.
- Every holding reply is listed in the digest with the reason.

**4. The first message after a quiet period takes a minute.**
Normal on the free plan: the service sleeps after about 15 idle minutes and has
to boot. Meta retries, and the message is queued on disk before the 200 answer.
If you want instant replies, keep a free uptime pinger (for example UptimeRobot)
on `/health` every 5 minutes. That uses the 750 free hours, so it is close to the
monthly cap.

**5. Messages arrive at Meta but nothing reaches Render.**
- The Meta app is in **Development mode**: only numbers added as test recipients
  can message the bot. Add the sender in **API Setup → To → Manage phone number
  list** and verify the code.
- The **messages** webhook field is not subscribed (Part E, step 17).
- The wrong app or the wrong WhatsApp Business Account is open in the dashboard.
- The number is registered on a different WABA than the app.
- Check **WhatsApp → API Setup** that the Phone number ID matches
  `WHATSAPP_PHONE_NUMBER_ID`.

**6. Replies fail with an error in the logs but the webhook works.**
- `WHATSAPP_TOKEN` expired. The 24-hour token from API Setup is for testing
  only; create the permanent System User token.
- `WHATSAPP_PHONE_NUMBER_ID` is the phone number, not the Phone number ID.
- The person messaged more than 24 hours ago; WhatsApp only allows free-form
  replies inside 24 hours of their last message.

**7. Build fails on Render.**
- `npm ci` needs `package-lock.json`. It is in the repo; do not delete it.
- The Node version is pinned in `.node-version` and `NODE_VERSION` (24.22.1).
  Keep them the same.
- Read the first error line in the build log, not the last.

**8. Contact memory and the digest reset.**
Expected on the free plan. See the limitation section. Do not treat it as a bug.

---

## Part H — When to leave the free plan

Move to a paid Render instance with a persistent disk, or to an always-on home
machine, when any of these is true:

- you rely on the digest and cannot lose a message,
- you want replies in a few seconds at any hour,
- you pass 750 instance hours or want a second service,
- you want the contact memory to last.

The code does not change. On Render, add a disk mounted at `/data` and set
`DATA_DIR=/data`. On a home machine, keep `DATA_DIR=data`.
