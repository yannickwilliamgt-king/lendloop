# LendLoop

> **Borrow what you need. Lend what you don't.**

A neighborhood tool-lending board: neighbors list the tools they are willing to lend, request to borrow from each other, and receive automated notifications and overdue reminders handled by **n8n**.

**Stack:** Next.js 16 (App Router) · TypeScript · Clerk (auth) · Convex (data + backend logic) · n8n (self-hosted with Docker) · Tailwind CSS v4 · Vitest + convex-test.

---

## Features

**Public page (`/`)**
- LendLoop name and tagline.
- Read-only list of available tools with **name and category only**, loaded from Convex. The query returns no owner, condition or description.
- A **"Sign in to lend or borrow"** button wired to Clerk.

**Signed-in experience (`/app`)**
- **All tools**: every listing with its availability (*available* / *on loan*), filterable by category, the lender's first name and a ★ *Trusted* badge.
- **My listings**: create, edit and delete my tools (name, category, condition, short description).
- **My requests**: request a tool for a date range, follow its status, cancel while pending.
- **Incoming requests**: approve or decline requests on my tools, and mark a loan as returned.
- Each loan shows its recent **automation activity**, e.g. *"⏰ Overdue reminder — sent 2 days ago"*.

**Admin**
- Remove any listing. Its pending requests are declined automatically and the borrowers are notified.
- View all loans and mark a lender as **Trusted Lender**.
- **Automation health**: queued and failed notifications, plus errors reported by the n8n error workflow.

## Languages (English, French, Spanish)

- **Interface:** typed dictionaries in `src/i18n/{en,fr,es}.ts`. TypeScript refuses a translation that misses a key.
  - The language is picked from the user's saved choice, then the browser's language, then English.
  - It can be changed with the 🌐 selector in the header.
  - Dates and relative times ("2 hours ago", "hace 2 horas") use `Intl`.
- **Clerk** sign-in screens follow the chosen language (`@clerk/localizations`).
- **Server errors** carry a stable `key` and `params` (e.g. `invalid.tooLong`, `{ max: 30 }`), which the UI translates. The English `message` stays as a fallback for logs and tests.
- **Notifications:** each user's language is saved in Convex (`users.locale`) and sent in the webhook payload. n8n writes notifications and reminders in that language.
- **Listings are translated automatically** with the [DeepL API](https://developers.deepl.com) (Free plan: 500,000 characters per month):
  - **On demand.** When a signed-in reader sees a listing written in another language, a Convex action translates it.
  - **Batched.** Up to 25 listings go to DeepL in a single request.
  - **Cached.** The result is stored in the `translations` table, so each listing is translated once per language. Reactive queries show it straight away.
  - **Shown with its source.** The card says "Translated from English · Show original".
  - **Exceptions.** Owners always see their own text. A listing already in the reader's language is marked as such and never re-sent.
  - **Edits.** Editing a listing deletes its translations. A translation that finishes after an edit is discarded.
  - **Quota safety.** Anonymous visitors only see cached translations (public page) and never call DeepL. If the key is missing or DeepL fails (e.g. quota reached, HTTP 456), the original text is shown.
  - **Data minimisation.** Only the tool's name and description are sent, never who owns it.

## Architecture

```mermaid
flowchart LR
  B[Browser<br/>Next.js + Clerk] -- Clerk JWT --> C[(Convex<br/>queries & mutations)]
  C -- "outbox → signed webhook (HMAC)" --> N1[n8n: Loan request notification]
  N2[n8n: Daily overdue reminders] -- "signed GET /n8n/overdue-loans" --> H[Convex HTTP actions]
  N2 -- "signed POST /n8n/reminders (idempotent)" --> H
  N3[n8n: Error handler] -- "signed POST /n8n/workflow-errors" --> H
  H --> C
  N1 -. failure .-> N3
  N2 -. failure .-> N3
```

| Path | Role |
|---|---|
| `convex/schema.ts` | Tables: `users`, `tools`, `loans`, `outbox`, `reminders`, `automationErrors` |
| `convex/lib/auth.ts` | `requireUser` / `requireAdmin`: every protected function starts here |
| `convex/tools.ts`, `convex/loans.ts`, `convex/users.ts` | Business rules and role checks |
| `convex/outbox.ts` | Transactional outbox and signed delivery to n8n, with retries |
| `convex/http.ts`, `convex/automation.ts` | Signed endpoints called by n8n |
| `convex/lib/hmac.ts` | HMAC-SHA256 signing and verification (shared format) |
| `src/app/page.tsx` | Public page |
| `src/app/app/page.tsx`, `src/components/dashboard/*` | Signed-in dashboard |
| `src/proxy.ts` | Clerk proxy: redirects signed-out users away from `/app` (UX only) |
| `n8n/code/*.js` | Code-node sources (readable, reviewed as code) |
| `n8n/build-workflows.mjs` → `n8n/workflows/*.json` | Exported workflows, generated from the sources above |
| `docker-compose.yml` | Self-hosted n8n |

## Roles and rules

Roles are stored in Convex and **enforced in Convex functions**. The UI only hides buttons it knows the server would refuse.

| Action | user | admin |
|---|---|---|
| See the public list | ✓ (also signed out) | ✓ |
| Create a listing | ✓ | ✓ |
| Edit / delete a listing | own only | delete any (moderation) |
| Request to borrow | not own tools | not own tools |
| Approve / decline | requests on own tools | requests on own tools |
| Mark as returned | own tools | any loan |
| Cancel a request | own pending requests | own pending requests |
| View all loans, Trusted Lender, automation health | ✗ | ✓ |

Other rules enforced on the server:
- Dates must be valid, the start cannot be in the past, the end is on or after the start, and a loan lasts 30 days at most.
- A request is refused if it overlaps an approved loan. Approval re-checks overlaps and availability.
- Someone else's loan answers **404 "not found"**, not 403, so its existence is not revealed.
- Nobody can choose their own role. Everyone starts as `user`, and only an operator can promote someone, with an internal function run from the CLI or dashboard:
  `npx convex run users:setRole '{"email":"you@example.com","role":"admin"}'`

## Automation with n8n

### 1. Request notification: Convex → n8n
1. Every mutation that changes a loan (requested, approved, declined, cancelled, returned) writes an **`outbox` row in the same transaction**. A status change can never happen without its notification being queued.
2. A scheduled Convex action POSTs the event to the n8n webhook, **signed with HMAC-SHA256**.
3. n8n verifies the signature on the **raw body** (5-minute timestamp tolerance, constant-time comparison) and answers 401 if it is invalid.
4. n8n **de-duplicates by event id**: a retried delivery is acknowledged but not re-sent. The id is only remembered after a successful send, so a failed send is retried.
5. The notification is a **logged mock** that contains only what is needed: recipient first name, tool name, dates and status.
6. If n8n is down or answers non-2xx, Convex retries after 30 s, 2 min, 10 min, 1 h and 6 h, then marks the event `failed`. Failed events are visible in the admin page.

### 2. Overdue reminders: n8n → Convex
1. A **Schedule Trigger** runs every day at 08:00. A **"Run now"** manual trigger runs the same flow on demand, for demos or `n8n execute --id=lendloopOverdue1`.
2. n8n calls the signed endpoint `GET /n8n/overdue-loans`. Convex returns approved loans whose end date has passed, each with a **`reminderKey` = `loanId:YYYY-MM-DD`**.
3. n8n sends one reminder per loan (logged mock). A failure on one loan does not stop the others: it is written back as `failed`.
4. n8n writes the result back with the signed endpoint `POST /n8n/reminders`. The write-back is **idempotent**:
   - the same key twice is a `duplicate` no-op;
   - a later `sent` upgrades an earlier `failed`;
   - loans already reminded today are no longer returned, so re-running the workflow does not spam.
5. The app shows *"Overdue reminder — sent 2 days ago"* on the loan.

### 3. Error workflow
Both workflows use **"LendLoop – Error handler"** as their error workflow. It reports the workflow, node and message to Convex (`POST /n8n/workflow-errors`, signed), and admins see it in **Automation health**. HTTP nodes also retry 3 times, 5 s apart, before failing.

### Signature format (both directions)
```
X-LendLoop-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256>
signed string:        <t>.<METHOD>.<path>.<raw body>
```
- The method and path are signed, so a signature for one endpoint cannot be replayed on another.
- The timestamp is signed, so an old request cannot be replayed after 5 minutes.
- There are **two different secrets**: `N8N_WEBHOOK_SECRET` (Convex → n8n) and `N8N_CALLBACK_SECRET` (n8n → Convex). A leak only opens one direction.

## Local setup

**Requirements:** Node.js 20+, Docker, a free [Clerk](https://clerk.com) account. Convex can run fully locally without an account.

```bash
npm install
```

### 1. Convex
```bash
npx convex dev          # first run: choose a cloud project, or "run locally" (no account needed)
```
This writes `NEXT_PUBLIC_CONVEX_URL` and `NEXT_PUBLIC_CONVEX_SITE_URL` to `.env.local`.

### 2. Clerk
1. Create an application in the Clerk dashboard (e-mail sign-in is enough).
2. Open **Integrations → Convex** and activate it. Copy the **Frontend API URL**.
3. Put the keys in `.env.local`:
   ```
   NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...
   CLERK_SECRET_KEY=sk_test_...
   ```
4. Tell Convex who issues the tokens:
   ```bash
   npx convex env set CLERK_JWT_ISSUER_DOMAIN https://<your-app>.clerk.accounts.dev
   ```
5. Add the user's name and e-mail to the session token. They are not in it by default. Go to **Configure → Sessions → Customize session token** and add:
   ```json
   { "name": "{{user.full_name}}", "email": "{{user.primary_email_address}}" }
   ```
   Convex reads them from the verified token, never from the client. Without them, users show as "Neighbor" and notifications carry no e-mail.

### 3. Automatic translation (optional)
Create a free DeepL API account, then:
```bash
npx convex env set DEEPL_API_KEY <your-key>:fx   # Free keys end with ":fx"
```
Without it, LendLoop works the same and shows listings untranslated.

### 4. Secrets shared with n8n
```bash
npx convex env set N8N_WEBHOOK_SECRET  "$(openssl rand -hex 32)"
npx convex env set N8N_CALLBACK_SECRET "$(openssl rand -hex 32)"
npx convex env set N8N_WEBHOOK_URL     http://localhost:5678/webhook/lendloop-loan-events
cp n8n/.env.example n8n/.env   # copy the same two secret values + an N8N_ENCRYPTION_KEY
```

### 5. n8n
```bash
docker compose up -d     # http://localhost:5678, create the owner account on first visit
npm run n8n:import       # imports the 3 workflows
```
In n8n, open each workflow and **activate** it. The two main workflows already point to the error workflow (settings → Error workflow).

> If Convex runs in the cloud, it must be able to reach the webhook. Expose n8n with a tunnel or a domain, then set `N8N_PUBLIC_URL` and update `N8N_WEBHOOK_URL`.

### 6. Run
```bash
npm run seed    # optional: a few demo tools from two fictional neighbors
npm run dev     # http://localhost:3000
```
Sign in, then promote yourself to admin if you want to try moderation:
`npx convex run users:setRole '{"email":"you@example.com","role":"admin"}'`

### Environment variables

| Where | Variable | Purpose |
|---|---|---|
| `.env.local` (Next.js) | `NEXT_PUBLIC_CONVEX_URL` | Convex client URL (written by `convex dev`) |
| | `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Clerk |
| Convex deployment | `CLERK_JWT_ISSUER_DOMAIN` | Accept Clerk tokens |
| | `N8N_WEBHOOK_URL` | Where loan events are sent (unset = automation off, events marked `skipped`) |
| | `N8N_WEBHOOK_SECRET` | Signs Convex → n8n |
| | `N8N_CALLBACK_SECRET` | Verifies n8n → Convex |
| | `DEEPL_API_KEY` | Optional: automatic translation of listings |
| `n8n/.env` | `CONVEX_SITE_URL` | Convex HTTP actions base URL (`*.convex.site`) |
| | `LENDLOOP_WEBHOOK_SECRET` | = `N8N_WEBHOOK_SECRET` |
| | `LENDLOOP_CALLBACK_SECRET` | = `N8N_CALLBACK_SECRET` |
| | `N8N_ENCRYPTION_KEY` | Encrypts n8n's own credential store |

Secrets live only in environment variables: `.env*` and `n8n/.env` are gitignored, and the exported workflow JSON only references `$env.*` names, never values.

## Tests

```bash
npm test
```
23 tests with `convex-test` run the real Convex functions against an in-memory backend:
- the public query exposes no owner data;
- users cannot edit, delete or answer what is not theirs;
- admin-only functions refuse users, and roles cannot be self-assigned;
- the loan lifecycle (request → approve → returned) and its date and overlap rules;
- outbox delivery is signed, holds only the recipient's contact, is retried 5 times and then marked failed;
- n8n endpoints reject unsigned, wrongly signed, expired and cross-endpoint-replayed calls;
- reminder write-backs are idempotent, and re-runs do not re-remind;
- workflow errors reach the admin view;
- translations: one batched DeepL call then cache hits, same-language listings, edits invalidate the cache, no call for anonymous visitors or without a key, original text kept when DeepL fails.

The integration was also checked end to end against a real n8n 2.49 in Docker and a local Convex backend:
- an unsigned or tampered webhook gets 401;
- a signed event is processed, and the same event replayed is acknowledged as `duplicate`;
- a loan request is delivered from the outbox;
- the overdue run writes one `sent` reminder, and a second run the same day finds nothing to remind;
- a failing node shows up in `automationErrors` through the error workflow.

To try it yourself, backdate an approved loan with `npx convex run seed:backdateLoan '{"loanId":"…","daysAgo":3}'`.

## Security and data-minimisation decisions

- **Authorization on the server.** Every Convex function resolves the caller from the Clerk JWT and checks ownership or role before reading or writing. The Next.js proxy only improves UX.
- **Least data per audience.**
  - The public list returns name and category only.
  - Signed-in users see a lender's first name, never their e-mail.
  - A webhook carries only the one recipient's first name and e-mail, plus tool name, dates and status. No user ids, and nothing about the other party.
  - n8n logs never contain e-mails.
- **No silent failures.** Outbox states (`pending → delivered | failed | skipped`), HTTP retries, an error workflow and an admin health view.
- **Idempotency everywhere it matters.** Outbox delivery is keyed by event id (n8n de-duplicates), and reminders by `loanId:day`.
- **Signed, replay-resistant integration** in both directions, with separate secrets, a timestamp tolerance and constant-time comparison.
- **Input validation** on every mutation (lengths, enums, dates) and on HTTP bodies (zod).
- **Not found = 404** for resources the caller cannot see.

## What I would change for production

- **Real notifications.** Replace the mock Code nodes with an e-mail provider (Resend/Postmark) or Slack node, using n8n **credentials**. Add per-user notification preferences and an unsubscribe link.
- **Secrets management.**
  - Store the shared secrets in a secret manager (Doppler, AWS Secrets Manager).
  - Rotate them with a dual-secret window: accept the `v1` signatures of both the old and the new secret during the switch.
  - Use n8n's external secrets.
- **n8n hardening.**
  - Run in queue mode with Postgres and Redis instead of SQLite, behind TLS and a reverse proxy.
  - Expose only `/webhook/*` publicly, with the UI behind SSO or a VPN.
  - Pin the image version and enable backups.
- **Dead-letter replay.** Add an admin button to re-queue `failed` outbox events once n8n is healthy again.
- **Time zones.** Store each neighborhood's time zone and compute "overdue" and reminder time locally instead of in UTC.
- **Abuse limits.** Rate-limit requests per user, cap pending requests, and add reporting and blocking between neighbors.
- **Observability.** Sentry on the front end and Convex, structured logs shipped to Datadog, an alert when `failed` notifications or workflow errors appear, and a dashboard for delivery latency.
- **Data lifecycle.** Delete or anonymise users through a Clerk webhook, purge old outbox and reminder rows, and keep an audit log of admin actions.
- **CI.** Run tests, type-check and lint on every PR, plus a Playwright end-to-end run against a preview Convex deployment.

## How this was built

I used Claude Code (an LLM coding assistant), as allowed by the assignment, and reviewed and tested every change myself.
