# Setup checklist

Tick each box. Only you can do these steps. Nothing here needs a bank card.

## 1. Before the computer work

- [ ] I have a **new SIM number** that can receive one SMS. It is not my personal
      WhatsApp number.
- [ ] I have a **Meta (Facebook) account** and can open
      <https://business.facebook.com>.
- [ ] I have a **GitHub account**: `omer266`.
- [ ] I have about 45 minutes, with my phone next to me.

## 2. Meta: business and app

- [ ] Created a **Business portfolio** at business.facebook.com (free).
- [ ] Created an app at <https://developers.facebook.com/apps>:
      use case **Other** → type **Business**.
- [ ] Added the product **WhatsApp** → **Set up**.
- [ ] Meta created a **WhatsApp Business Account (WABA)**. I can see it in
      **WhatsApp → API Setup**.

## 3. Meta: the number

- [ ] **WhatsApp → API Setup → Add phone number**: entered the new SIM number.
- [ ] Verified it with the SMS/voice code.
- [ ] Chose a **display name** (Meta may review it; that is normal).
- [ ] Set the **6-digit two-step PIN** and wrote it down somewhere safe.
      I will need it if I ever re-register the number.

## 4. Meta: the values

- [ ] **Phone number ID** copied from **API Setup**. It is a long number, not the
      phone number.
- [ ] **App Secret** copied from **App settings → Basic**.
- [ ] **Permanent access token** created:
      Business settings → **Users → System users** → Add (Admin) →
      Add assets (my app + my WABA) → **Generate new token** →
      tick `whatsapp_business_messaging` and `whatsapp_business_management`.
- [ ] I invented a long random **verify token** (letters + numbers).
- [ ] I invented a second long random **admin token**.
- [ ] My own WhatsApp number is written as digits with country code, no `+`
      (for example `923001234567`).

## 5. Free AI keys

- [ ] **Groq**: created a key at <https://console.groq.com/keys> (no card).
- [ ] **Gemini**: created a key at <https://aistudio.google.com/apikey> (no card,
      and Google may use free-tier prompts to improve its products).

## 6. Render

- [ ] Pushed the repo to `https://github.com/omer266/wa-ai-agent` and confirmed
      that `.env` is **not** on GitHub. (See `DEPLOY-RENDER.md`.)
- [ ] Created a free Render account with GitHub (no card).
- [ ] **New → Blueprint** → picked the repo → Render read `render.yaml`.
- [ ] Entered all secret environment variables in the dashboard.
- [ ] Waited for status **Live**.
- [ ] Opened `https://YOUR-URL.onrender.com/health` and saw `"ok":true`
      and `"problems":[]`.

## 7. Connect WhatsApp to Render

- [ ] Meta → **WhatsApp → Configuration → Webhook → Edit**.
- [ ] Callback URL: `https://YOUR-URL.onrender.com/webhook`.
- [ ] Verify token: the exact `WHATSAPP_VERIFY_TOKEN` value.
- [ ] Clicked **Verify and save** successfully.
- [ ] Subscribed to the **messages** webhook field.
- [ ] Added my own number as a test recipient in **API Setup** and verified it.
- [ ] Sent a test message to the bot number and got a reply.
- [ ] Render logs show `[agent] replied`.
- [ ] Opened `/admin/digest?token=MY_ADMIN_TOKEN` and saw the test message.

## 8. After the first success

- [ ] Added the people who must always get a holding reply to
      `IMPORTANT_CONTACTS` (comma separated numbers), if any.
- [ ] Sent `digest` from my own phone to the bot number and got the digest.
- [ ] Read the "no disk" limitation in `DEPLOY-RENDER.md` and decided:
      stay on free (memory can reset) or move to a paid disk / home machine later.
- [ ] Checked that the agent answers in my style. If not, edit `src/persona.js`
      on GitHub; Render redeploys by itself.

---

## Never share these values

Anyone with one of these can read messages, send as your business, or spend your
free AI quota. Do **not** put them in a chat (including with an AI assistant), a
screenshot, a GitHub file, a public repo, a video, or a message to a "helper".

- `WHATSAPP_TOKEN` (permanent access token)
- `WHATSAPP_APP_SECRET` (App Secret)
- `GROQ_API_KEY`
- `GEMINI_API_KEY`
- `ADMIN_TOKEN`
- `WHATSAPP_VERIFY_TOKEN` (less dangerous, but keep it private too)
- the **6-digit two-step PIN** of the WhatsApp number
- your GitHub **personal access token**
- your Render account password

If one of them leaks: delete the key in the provider dashboard, make a new one,
update Render, and save. For the WhatsApp token, revoke it in Business settings
and generate a new one.

Safe to share: the Render URL, the bot's phone number, and the names of the
environment variables. Never the values.
