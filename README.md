# Future Me 

A private, single-user "letters to my future self" app. Write a letter, pick when it should
arrive (6 months to 10 years, or any date and time), and it shows up in your inbox on that day.

Runs on Cloudflare Workers + D1, sends mail through Resend, and sits behind Cloudflare Access so
only you can reach it. Letter subjects and bodies are encrypted at rest.

- **Write** letters with markdown, quick delivery presets, and an optional **seal** (you can't open
  or edit a sealed letter until it arrives).
- **Upcoming** letters show only subject, date and a countdown. **Delivered** letters are readable,
  and the **Archive** shows all of them.
- **Edit / delete** before delivery (with confirmation). **Export** everything as decrypted JSON.
- An **hourly cron** delivers due letters, with retries (5 attempts), no double sends, and no lost
  letters.

---

## Contents

1. [How it works](#how-it-works)
2. [Project layout](#project-layout)
3. [Setup and deploy](#setup-and-deploy) (step by step)
4. [Local development](#local-development)
5. [Testing the cron locally](#testing-the-cron-locally)
6. [Tests](#tests)
7. [Operating it](#operating-it) (backups, failed letters, swapping the mailer)

---

## How it works

### Privacy and security

| Layer | What it does |
| --- | --- |
| **Cloudflare Access** | Blocks everyone but your email at the edge (one-email Allow policy). |
| **JWT check in the Worker** (`src/auth.ts`) | Every request must carry a valid `Cf-Access-Jwt-Assertion`: RS256 signature checked against your team's public keys, plus `aud`, `iss`, expiry, and `email == MY_EMAIL`. Anything else gets a **403**. This keeps the app private even if Access is misconfigured or the Worker is reached another way. |
| **No public Worker URLs** | `workers_dev = false` and `preview_urls = false`, so the custom domain is the only way in. |
| **Encryption at rest** (`src/crypto.ts`) | Subject and body are encrypted with AES-256-GCM (WebCrypto) using the `LETTER_KEY` secret. Every write (create and edit) gets fresh random IVs, a separate 12-byte IV for each field (both stored in the `iv` column). Each ciphertext is bound to its letter id and field, so ciphertexts can't be swapped between rows. |
| **No content in logs** | Logs contain letter ids, outcomes and error messages only. Tests check this. |
| **Browser hardening** | Strict CSP (no inline scripts, no third-party anything), `no-store` caching, no framing, `no-referrer`, and CSRF protection on all form posts. Markdown is rendered by a small built-in renderer that escapes all HTML and only allows `http(s)`/`mailto` links. |
| **DEV_BYPASS** | Skips the Access check for local dev, but only when set to `true` **and** the request is for `localhost`/`127.0.0.1`. If it's ever set in production by mistake, it does nothing. |

### Delivery guarantees (`src/deliver.ts`)

Every hour the cron job:

1. Finds letters with `status = 'scheduled'`, `deliver_at <= now`, fewer than 5 attempts, and no
   attempt in the last 30 minutes.
2. **Claims** each one with an atomic conditional `UPDATE` (attempts + 1, `last_attempt_at = now`).
   Only one run can win a claim, so overlapping runs can't both send.
3. Decrypts it, renders the email ("A letter from your past self, written on <date>") and sends it
   with an **idempotency key** (`letter-<id>-<updated_at>`).
4. Marks it `delivered` with a timestamp.

If sending fails, the error is stored in `last_error` and the next hourly run tries again. After 5
failed attempts the letter becomes `failed` and shows up in the app with the error and a **Retry**
button. If the Worker crashes between sending and marking the letter delivered, the next run
resends with the same idempotency key, and Resend drops the duplicate (it remembers keys for 24
hours).

---

## Project layout

```
src/
  index.tsx        App wiring: security headers, Access check, CSRF, routes, cron handler
  env.ts           Bindings / vars / secrets type
  auth.ts          Cloudflare Access JWT verification + DEV_BYPASS
  crypto.ts        AES-GCM encrypt/decrypt
  dates.ts         Presets, time zones, validation, countdown
  validation.ts    Letter form parsing and validation
  policy.ts        Who can open / edit / delete what (sealed rules)
  db.ts            Every D1 query
  deliver.ts       The delivery job (claim, send, mark, retry)
  mailer.ts        Mailer interface + Resend implementation
  markdown.ts      Small, safe markdown renderer
  routes.tsx       Pages and form handlers
  renderer.tsx     Wraps pages in the layout
  views/           layout, pages, email template, CSS/JS
migrations/
  0001_create_letters.sql
scripts/
  generate-key.mjs   Prints a new LETTER_KEY
  trigger-cron.mjs   Fires the cron handler of a local dev server
test/                Vitest, running inside workerd against a real local D1
```

---

## Setup and deploy

You need:

- **Node.js 20+**
- A **Cloudflare account** with a **domain on Cloudflare** (e.g. `example.com`). The app will live
  on a subdomain such as `letters.example.com`.
- A **Resend account** (the free tier is plenty).

All `wrangler` commands below run through `npx`, so nothing has to be installed globally.

### 1. Install

```sh
npm install
npx wrangler login
```

### 2. Create the D1 database

```sh
npx wrangler d1 create futureme
```

Copy the `database_id` it prints into `wrangler.toml`:

```toml
[[d1_databases]]
binding = "DB"
database_name = "futureme"
database_id = "<paste it here>"
```

Then create the table:

```sh
npm run db:migrate:remote
```

### 3. Choose your hostname and time zone

In `wrangler.toml`:

```toml
routes = [
  { pattern = "letters.example.com", custom_domain = true },   # your subdomain
]

[vars]
TIMEZONE = "Asia/Ho_Chi_Minh"   # any IANA zone name; the date picker and all dates use it
```

`wrangler deploy` creates the DNS record and certificate for the custom domain automatically.

### 4. Create the encryption key

```sh
npm run gen-key
npx wrangler secret put LETTER_KEY      # paste the key when prompted
```

> **Save the key in your password manager.** If you lose it, your letters can't be decrypted.
> Don't change it once letters exist (key rotation isn't supported).

### 5. Set up Resend and your sending domain

1. In Resend, go to **Domains → Add domain**. Use your domain or a subdomain such as
   `mail.example.com`.
2. Add the DNS records Resend shows you (SPF, DKIM, and an MX record for bounces) in the Cloudflare
   dashboard under **DNS → Records**. Resend can also add them for you through its Cloudflare
   integration. Wait until the domain shows **Verified**.
3. Go to **API Keys → Create API key**, with **Sending access** limited to that domain.
4. Store the key and your own email address as secrets:

   ```sh
   npx wrangler secret put RESEND_API_KEY
   npx wrangler secret put MY_EMAIL         # where letters get delivered; also the only allowed login
   ```

5. Set the sender in `wrangler.toml`. It must use the verified domain:

   ```toml
   MAIL_FROM = "Future Me <letters@mail.example.com>"
   ```

### 6. Protect the app with Cloudflare Access (one-email policy)

In the [Cloudflare Zero Trust dashboard](https://one.dash.cloudflare.com/) (menu names can shift
slightly over time):

1. **Team domain:** if this is your first time, pick a team name. Your team domain is
   `https://<team>.cloudflareaccess.com`. It's shown under **Settings → Team name and domain**.
2. **Login method:** under **Settings → Authentication**, make sure **One-time PIN** is enabled
   (or add Google/GitHub if you prefer).
3. Go to **Access → Applications → Add an application → Self-hosted**.
   - **Application name:** Future Me
   - **Session duration:** whatever you like (e.g. 24 hours or 1 week)
   - **Public hostname:** `letters.example.com` (the same as in `wrangler.toml`)
4. Add a **policy**:
   - **Action:** Allow
   - **Include → Emails:** your email address, and nothing else
5. Save the application, open it again, and copy the **Application Audience (AUD) Tag** from its
   overview/basic information.
6. Put both values into `wrangler.toml`:

   ```toml
   ACCESS_TEAM_DOMAIN = "https://<team>.cloudflareaccess.com"
   ACCESS_AUD = "<the AUD tag>"
   ```

### 7. Deploy

```sh
npm run deploy
```

Open `https://letters.example.com`. Access asks you to log in (with a PIN emailed to you), and then
you're in.

### 8. Check that it's locked down

```sh
curl -I https://letters.example.com      # Access answers (redirect to its login page), not the app
```

Requests that get past Access without a valid JWT for your email (for example, if the Access app is
deleted) get a plain `403 Forbidden` from the Worker. There's no `workers.dev` URL.

To check delivery end to end, write a letter with a **custom** date about 10 minutes ahead, then
watch the logs at the top of the next hour:

```sh
npx wrangler tail
```

You'll see `{"event":"delivery","id":"…","outcome":"delivered",…}`, then the email arrives.

---

## Local development

```sh
cp .dev.vars.example .dev.vars    # then fill it in:
npm run gen-key                   #   -> LETTER_KEY (any key is fine locally)
npm run db:migrate:local
npm run dev
```

Open <http://localhost:8787>. `.dev.vars` sets `DEV_BYPASS=true`, so the Access check is skipped,
but only for `localhost`.

> Use `npm run dev`, not plain `wrangler dev`. Because `wrangler.toml` has a custom-domain route,
> `wrangler dev` would otherwise present requests as `letters.example.com`, and the bypass (correctly)
> refuses non-local hosts. The script passes `--local-upstream localhost` to fix that.

The local database lives in `.wrangler/state` (git-ignored).

## Testing the cron locally

`npm run dev` runs with `--test-scheduled`, which lets you fire the cron handler by hand:

1. Start `npm run dev` and write a letter in the browser.
2. Make it due right away. The form only accepts future dates, so backdate it in the local DB:

   ```sh
   npx wrangler d1 execute futureme --local --command "UPDATE letters SET deliver_at = '2000-01-01T00:00:00.000Z'"
   ```

3. In a second terminal, trigger the cron:

   ```sh
   npm run cron:local
   ```

4. The dev terminal shows `{"event":"delivery",…}` and a `delivery_run` summary.
   - With a real `RESEND_API_KEY`, a real `MY_EMAIL` and a verified `MAIL_FROM` in `.dev.vars`, the
     email arrives and the letter moves to **Delivered**.
   - With a placeholder key, the attempt fails (`Resend responded 401`). The letter stays upcoming
     with "Delivery attempt 1 failed, retrying hourly". That's the retry path working.
   - A failed attempt is leased for 30 minutes. To retry right away locally, clear the lease:
     `npx wrangler d1 execute futureme --local --command "UPDATE letters SET last_attempt_at = NULL"`.

## Tests

```sh
npm test            # vitest, inside the Workers runtime with a local D1
npm run typecheck
```

| File | Covers |
| --- | --- |
| `test/crypto.test.ts` | Round-trip, fresh/distinct IVs, wrong key, tampering, id/field binding, key validation |
| `test/dates.test.ts` | Future-date validation, datetime-local parsing, time zones and DST, presets (month-end clamping), countdown, form validation |
| `test/deliver.test.ts` | Delivery job with a mocked mailer: sends once, idempotent reruns, overlapping runs, failure → lease → retry, give up after 5, manual retry, undecryptable letters, no content in logs |
| `test/auth.test.ts` | Access JWT verification (signature, aud, iss, email, expiry, alg, kid) and the DEV_BYPASS guard |
| `test/markdown.test.ts` | Formatting, plus XSS: raw HTML, `javascript:` links, attribute breakout |
| `test/app.test.ts` | End-to-end through the Worker: 403s, privacy headers, CSRF, create/list/open/export, edit with fresh IVs, sealed rules, read-only delivered letters |

---

## Operating it

**Backups.** Use **Export** (top right) to download every letter as decrypted JSON, including
sealed ones, since a backup has to be complete. Keep the file somewhere safe; it's plaintext. D1
also keeps 30 days of point-in-time history (`npx wrangler d1 time-travel --help`).

**Failed letters.** If a letter fails 5 times in a row (e.g. Resend key revoked, domain unverified),
it shows as *delivery failed* with the last error. Fix the cause, then press **Retry delivery**. It
goes out on the next hourly run.

**Timing.** The cron runs at minute 0 of every hour (UTC), so a letter arrives within an hour after
its delivery time.

**Changing the time zone.** Edit `TIMEZONE` and redeploy. Stored times are UTC, so existing letters
keep their exact delivery moment; they're just displayed in the new zone.

**Swapping the mailer.** Mail goes through the `Mailer` interface in `src/mailer.ts`. To use
Cloudflare's `send_email` binding (or anything else) instead of Resend, write a class with a
`send({ to, subject, html, text, idempotencyKey })` method and return it from `createMailer()`.
Nothing else changes. Keep in mind that `send_email` has no idempotency keys, so the
crash-between-send-and-mark window could, rarely, produce a duplicate.

**Dependencies.** Runtime: `hono` only. Dev: `wrangler`, `typescript`, `vitest`,
`@cloudflare/vitest-plugin`, `@cloudflare/workers-types`.
