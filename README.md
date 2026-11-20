# SpendGood: Personal Finance & Budget Tracker

A personal finance web app for tracking income and expenses, budgeting, saving toward goals, and understanding spending habits. It is built for real use: data persists, authentication is real, and every figure on screen is calculated from your own transactions.

**Status:** live. The production site is hosted on Vercel, data and login on Supabase, and email alerts go out through Resend. All three run on free plans.

- **Production backend:** Supabase (PostgreSQL + Auth + Row Level Security + an Edge Function for email)
- **Zero-config demo:** with no Supabase credentials, the app runs in **Local demo mode**, storing data in the browser's localStorage behind the same repository interface and business rules. It is clearly labelled in the UI and is **not** secure storage.
- **Multi-user:** every user's data is isolated by Row Level Security. See [Multiple users](#multiple-users) for what to set up before inviting others.

For a non-technical overview and maintenance checklist, see **`SpendGood-Summary-and-Maintenance-Guide.pdf`** in this folder.

## Features

| Module | What it does |
|---|---|
| Dashboard | Total balance (per currency), income, expenses, net cash flow, savings rate and budget use, each with change vs the previous period and a sparkline. Income-vs-expenses chart (W/M/Q/Y), clickable category donut that drills into transactions, recent transactions, budget overview, goals, and data-driven insights |
| Transactions | Add / edit / duplicate / delete / view details. Search, filter (date, type, category, account, payment method, min/max amount), sort, paginate (server-side in Supabase mode). CSV import with preview, validation, per-row errors and duplicate detection. CSV export (filtered or all) |
| Budgets | Weekly, monthly (recurring from a start date) or custom-range budgets per category or for all expenses. Spent / remaining / utilization, 4-level status, previous-period comparison, 6-period trend, top categories vs last month |
| Categories | 15 default expense and 7 default income categories. Custom categories with icon and colour. Spending per category. Deleting a category that is in use requires reassigning its records (done atomically) |
| Savings Goals | Target, date, linked account. Add / withdraw (optionally as a real transfer between accounts), required monthly saving, milestones, mark complete, archive, full history |
| Accounts | Cash, checking, savings, bank, wallet, credit card, investment. Balances are derived from opening balance + transactions (audit trail). Transfers, archive/restore, per-account transactions |
| Recurring | Daily to yearly schedules, upcoming list (30 days, overdue flagged), confirm (creates the transaction once per occurrence), skip, pause/resume, cancel, reactivate |
| Reports | Cash flow, income, expenses, savings, budget performance. Date presets or custom range; account, category and currency filters; CSV export; print layout |
| Notifications | Budget 70/90/100% and period-ending alerts, due/overdue payments, goal milestones, monthly summary. Unread badge, mark read / all read, delete. Per-type **in-app and email** preferences. De-duplicated by a unique key in the database |
| Settings | Profile and avatar (changes are only saved when you click **Save profile**; Discard is available), currency, date format, week start, default dashboard period, light/dark/system theme, notification preferences, export all data (JSON) and transactions (CSV), import, load/reset/remove demo data, delete account, change password, sign out / sign out everywhere |
| Auth | Register, log in, log out, forgot/reset password (email via Supabase), protected routes |

Light and dark themes cover every control, including native dropdown lists and date pickers. The layout works on phones (bottom navigation), tablets and desktop.

## Technology stack

| Layer | Choice |
|---|---|
| Frontend | React 18, TypeScript (strict), Vite 5 |
| Styling | Tailwind CSS 3, shadcn/ui-style components on Radix primitives, Lucide icons |
| Data fetching | TanStack Query. Every mutation invalidates the cache, so all screens update together |
| Forms / validation | React Hook Form + Zod (client); CHECK constraints, composite FKs and triggers (server) |
| Charts | Recharts |
| Dates / CSV / toasts | date-fns, PapaParse, Sonner |
| Backend | Supabase: PostgreSQL, Supabase Auth, Row Level Security, SQL functions (RPC), Edge Functions (Deno), pg_cron + pg_net |
| Email | Resend (API for alerts; optional SMTP for Supabase Auth emails) |
| Hosting | Vercel (static SPA) |
| Tests | Vitest (76 tests) + a SQL RLS isolation script |

## Architecture

```
src/
  lib/            Pure business logic (no React): money, finance, recurrence, csv, alerts, validation
  data/
    repository.ts   The Repository interface that every screen uses
    supabaseRepo.ts Supabase/PostgreSQL implementation (production)
    localRepo.ts    localStorage implementation (local demo mode)
    demo.ts         Deterministic 6-month demo data generator (all rows flagged is_demo)
  hooks/          React Query hooks, auth context, theme, currency scope
  components/     ui/ (design system), shared/ (charts, icons, states), layout/
  features/       Cross-page features: transaction dialog, CSV import, notification bell
  pages/          One file per route
  test/           Vitest suites
supabase/
  migrations/     Schema, constraints, triggers, RLS policies, RPC functions, email support (apply in order)
  functions/send-notification-emails/   Edge Function that emails pending notifications via Resend
  cron/schedule_email_jobs.example.sql  Template for the pg_cron jobs (copy, fill in, run once)
  tests/rls_isolation.sql               Database-level user isolation test
docs/CALCULATIONS.md                    Financial rules and formulas
SpendGood-Summary-and-Maintenance-Guide.pdf   Plain-language summary and maintenance guide
```

Business rules are written once in `src/lib` and enforced again in PostgreSQL (constraints, triggers, RLS), so a modified client cannot bypass them.

## Getting started

### 1. Prerequisites
- Node.js 20+ (tested on Node 26). On Windows: `winget install OpenJS.NodeJS.LTS`, then reopen PowerShell.
- A Supabase project (free plan is fine) for secure multi-user use. Optional for a local demo.

### 2. Install and run (local demo mode)
```bash
npm install
npm run dev          # http://localhost:5173
```
Register any account (it is stored only in this browser), then click **Explore with demo data**.

**Windows/OneDrive tip:** the first `npm run dev` can be very slow inside a OneDrive folder. Building once and previewing is faster and matches production:
```bash
npm run build
npm run preview      # http://localhost:4173
```
`VITE_` settings are baked in at build time, so rebuild after changing `.env.local`.

### 3. Connect Supabase
1. Create a project at https://supabase.com and save the database password.
2. Copy the **Project URL** and the **Publishable key** (`sb_publishable_...`; the legacy *anon public* key also works) from **Project Settings > API Keys**. Never use the secret/service_role key in the app.
3. **Apply the database migrations in order.** Paste each file into **SQL Editor > New query** and run it:
   1. `supabase/migrations/20261119000001_schema.sql`
   2. `supabase/migrations/20261119000002_rls_and_functions.sql`
   3. `supabase/migrations/20261120000003_email_notifications.sql`

   (Alternatively use the Supabase CLI: `npx supabase link --project-ref <ref>` then `npx supabase db push`.)
4. *(Recommended)* Run `supabase/tests/rls_isolation.sql` in the SQL Editor. It creates two throwaway users, checks that neither can read or modify the other's data, and rolls back. A pass shows **`PASSED: all 8 RLS isolation checks succeeded`**; any failure stops with `ERROR: FAIL: ...`.
5. **Auth settings** (Dashboard > Authentication):
   - *URL Configuration:* set **Site URL** to your app URL (`http://localhost:4173` locally, your Vercel URL in production) and add `<app-url>/reset-password` for each URL you use to **Redirect URLs**.
   - *Sign In / Providers > Email:* enabled, with **Confirm email** on.
   - Supabase's built-in mailer only delivers to members of your Supabase organisation and is rate-limited. That's fine for a single owner; for other users, configure custom SMTP (see [Multiple users](#multiple-users)).
6. Create `.env.local` from the template and fill it in:
   ```bash
   cp .env.example .env.local        # PowerShell: Copy-Item .env.example .env.local
   ```
7. Rebuild and run. The "Local demo mode" banner disappears and data is stored in PostgreSQL. Data created in local demo mode stays in that browser and is not migrated (export to CSV and import if needed).

### Environment variables

| Variable | Required | Description |
|---|---|---|
| `VITE_SUPABASE_URL` | for Supabase mode | Project URL |
| `VITE_SUPABASE_ANON_KEY` | for Supabase mode | Publishable (or legacy anon) key. Safe in the browser **only because** every table has RLS |
| `VITE_ALLOW_LOCAL_MODE` | no (default `true`) | Set to `false` in production so a missing config shows an error instead of falling back to local mode |
| `VITE_EMAIL_NOTIFICATIONS` | no (default `false`) | Set to `true` only after the email function and cron jobs are deployed. Shows the email switches in Settings |

Never put the secret/service_role key in a `VITE_` variable: anything prefixed `VITE_` is bundled into the frontend.

## Email notifications

Alert emails are sent by the Supabase Edge Function `send-notification-emails` through [Resend](https://resend.com) (free plan: 3,000 emails/month, 100/day, shared across all users). Users opt in per alert type under **Settings > Notification preferences**; email is off by default, and an alert must be on in-app to be emailed.

How it works:
1. The app, or the daily database function `generate_scheduled_notifications()`, inserts a notification. Duplicates are blocked by the `(user_id, dedupe_key)` unique key.
2. Every 5 minutes, pg_cron calls the Edge Function, which emails up to 50 pending notifications whose type the owner has enabled. Each row is marked `sent`, `skipped` or `failed`, so nothing is emailed twice. Rate-limit and server errors are retried on the next run; notifications older than 48 hours are skipped rather than sent late.
3. Every day at **07:00 UTC** (08:00 WAT / GMT+1), the job also creates due-payment reminders and last month's summary, so these arrive even if the user hasn't opened the app.

### Setup (about 15 minutes, all in the dashboards)
1. **Resend:** create an API key (**API Keys > Create API key**). Choose a sender:
   - `SpendGood <onboarding@resend.dev>`: works without a domain, but **only delivers to your own Resend account email**, so log in to SpendGood with that address.
   - `SpendGood <alerts@yourdomain.com>`: needs a domain verified under Resend **Domains**; delivers to anyone.
2. **Deploy the function:** Supabase **Edge Functions > Deploy a new function > Via Editor**, name it exactly `send-notification-emails`, paste `supabase/functions/send-notification-emails/index.ts`, and deploy. Then turn **off** "Enforce JWT verification" in the function's settings. The function checks `CRON_SECRET` instead.
3. **Function secrets** (**Edge Functions > Secrets**):

   | Name | Value |
   |---|---|
   | `RESEND_API_KEY` | Resend key (`re_...`) |
   | `EMAIL_FROM` | Sender from step 1 |
   | `APP_URL` | Your app URL without a trailing `/` (used for links in emails) |
   | `CRON_SECRET` | A long random string, e.g. PowerShell: `[guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')` |

4. **Enable extensions:** **Database > Extensions**, then enable `pg_cron` and `pg_net`.
5. **Schedule the jobs:** copy `supabase/cron/schedule_email_jobs.example.sql` to `supabase/cron/schedule_email_jobs.sql` (git-ignored, because it will contain your secret). Fill in the function URL (`https://<project-ref>.supabase.co/functions/v1/send-notification-emails`) and the same `CRON_SECRET`, then run it **once** in the SQL Editor. Running it twice fails with "secret already exists".
6. Set `VITE_EMAIL_NOTIFICATIONS=true` in `.env.local` (and in Vercel for production), rebuild/redeploy, and switch on the email toggles in Settings.
7. **Test:** create a $10 Dining budget and add a $9 Dining expense, then trigger a send immediately:
   ```powershell
   Invoke-RestMethod -Method Post -Uri "https://<project-ref>.supabase.co/functions/v1/send-notification-emails" -Headers @{ "x-cron-secret" = "<CRON_SECRET>" }
   ```
   `sent: 1` means delivered to Resend. `Unauthorized` means the secret doesn't match. To see why something wasn't sent: `select title, email_status, email_error from notifications order by created_at desc limit 5;`

CLI alternative for steps 2-3: `npx supabase secrets set RESEND_API_KEY=... EMAIL_FROM="..." APP_URL=... CRON_SECRET=...` and `npx supabase functions deploy send-notification-emails --no-verify-jwt`.

Password-reset and sign-up emails are sent by Supabase Auth, not by this function.

## Deployment (Vercel)

The app is a static SPA. `vercel.json` provides SPA rewrites and security headers. `.vercelignore` stops `supabase/` (which may contain your filled-in cron script) and `.env*.local` from being uploaded.

From the project folder:
```bash
npx vercel login                 # required once per computer (the CLI no longer prompts automatically)
npx vercel                       # first run: create the project (accept the detected Vite settings)
npx vercel env add VITE_SUPABASE_URL production
npx vercel env add VITE_SUPABASE_ANON_KEY production
npx vercel env add VITE_ALLOW_LOCAL_MODE production       # value: false
npx vercel env add VITE_EMAIL_NOTIFICATIONS production    # value: true
npx vercel --prod                # publish; prints the production URL
```
Environment variables can also be added in the Vercel dashboard under **Project > Settings > Environment Variables**. Variables only take effect on the **next** deploy, so run `npx vercel --prod` after changing them.

After the first production deploy:
- Supabase **Authentication > URL Configuration:** set **Site URL** to the Vercel URL and add `<vercel-url>/reset-password` to **Redirect URLs** (keep the localhost entries for local use).
- Supabase **Edge Functions > Secrets:** set `APP_URL` to the Vercel URL.

To publish later changes: `npm test`, `npm run build`, then `npx vercel --prod`. Optionally connect the GitHub repo in Vercel (**Project > Settings > Git**) so every push to `main` deploys automatically.

**Netlify** also works: build `npm run build`, publish `dist`, same environment variables; `public/_redirects` handles SPA routing.

## Source control (GitHub)

The project is kept in a **private** GitHub repository. `.gitignore` keeps these out of Git:

| Ignored | Why |
|---|---|
| `.env`, `.env.local`, `.env.*.local` | Supabase URL/key and local settings |
| `*.txt` | Personal notes, which may contain keys |
| `supabase/cron/schedule_email_jobs.sql` | Filled-in cron script containing the real `CRON_SECRET` (the `.example.sql` template is committed) |
| `.vercel`, `node_modules`, `dist`, `tsconfig.tsbuildinfo` | Local/generated files |

Before committing, check `git status --short` for any of the above. If a secret is ever pushed, deleting the file is not enough (it stays in history): rotate the secret immediately (see [Maintenance](#maintenance)).

Day-to-day:
```bash
git add .
git commit -m "Describe the change"
git push
```

## Multiple users

The app is multi-user out of the box: each person registers with their own email and Row Level Security isolates their data. Before inviting others:

1. **Auth emails.** Supabase's built-in mailer only sends to your own organisation's members, so other people won't receive confirmation or password-reset emails. Fix it with a domain:
   - Buy a domain and verify it in Resend (**Domains**).
   - In Supabase **Authentication > Emails > SMTP Settings**, enable custom SMTP: host `smtp.resend.com`, port `465`, username `resend`, password = a Resend API key, sender e.g. `no-reply@yourdomain.com`.
   - (Not recommended: turning off **Confirm email** lets people sign up without verifying their address, and password resets still won't reach them.)
2. **Alert emails.** Change the `EMAIL_FROM` secret to an address on the verified domain. With `onboarding@resend.dev`, other users' alert emails are skipped.
3. **Who can join.** For invite-only use, turn off **Allow new users to sign up** (Authentication > Sign In / Providers) and add people via **Authentication > Users > Add user > Send invitation** (requires custom SMTP).
4. **Limits.** Resend's free 100 emails/day is shared by everyone. Supabase free covers 50,000 monthly active users and about 500 MB of data.

### Administering users (Supabase dashboard)

| Task | Where |
|---|---|
| See users, sign-up and last-login dates | **Authentication > Users** |
| Send a password reset | **Authentication > Users**, open the user, **Send password recovery** |
| Delete a user and all their data | Preferably the user, via **Settings > Delete account and data**. From the dashboard, first run the SQL below, then delete them in **Authentication > Users** |
| Usage against free-plan limits | **Usage** |
| Login or email problems | **Logs** (Auth, Edge Functions) |

Deleting a user directly in the dashboard currently fails with a foreign-key error, because transactions use `ON DELETE RESTRICT` on accounts. Clear their rows first:
```sql
delete from transactions where user_id = '<user-id>';
delete from recurring_transactions where user_id = '<user-id>';
delete from budgets where user_id = '<user-id>';
```

**Privacy:** RLS isolates users from each other, but the project owner can see all data in the dashboard's Table Editor. Tell users this, and don't browse their data. If others depend on the app, consider Supabase Pro ($25/month) for daily backups and no inactivity pausing.

## Maintenance

| How often | Task |
|---|---|
| Weekly | Use the app. **Supabase pauses free projects after 7 days of inactivity**; if paused, click **Restore project** in the dashboard (data is kept). Confirm paid bills on the Recurring page (they are never posted automatically). |
| Monthly | **Back up:** Settings > Export all data (JSON); the free plan has no backups. Check email delivery and the cron jobs (queries below). Check Supabase and Resend usage pages. |
| Every 3-6 months | Re-run `supabase/tests/rls_isolation.sql` (expect `PASSED`), and always after a database change. |
| Every 6-12 months | `npm outdated`; update dependencies one at a time and run `npm test` and `npm run build` before deploying. Major upgrades (e.g. Recharts 2 to 3) may need code changes. |
| Yearly | Re-check Supabase, Resend and Vercel pricing and limits. |

Health checks (SQL Editor):
```sql
-- email delivery
select title, email_status, email_error, created_at from notifications order by created_at desc limit 20;
-- cron jobs
select jobname, status, return_message, start_time
from cron.job_run_details d join cron.job j using (jobid) order by start_time desc limit 10;
```

Changing things safely:
- **Database changes:** add a **new** numbered migration file and run it once. Never edit or re-run applied migrations.
- **Email function changes:** paste the updated `index.ts` into the function in Supabase and deploy.
- **Rotate the Resend key:** create a new key, update `RESEND_API_KEY`, delete the old key.
- **Rotate `CRON_SECRET`:** update the function secret, then update the Vault copy:
  ```sql
  select vault.update_secret((select id from vault.secrets where name = 'spendgood_cron_secret'), '<new secret>');
  ```
- **New site URL / custom domain:** update Site URL and Redirect URLs (Supabase Auth) and `APP_URL` (function secrets).

### Troubleshooting

| Symptom | Likely cause / fix |
|---|---|
| Live site shows no data / "Failed to fetch" | Supabase project paused: restore it in the dashboard |
| Yellow "Local demo mode" box on the live site | Vercel env vars missing, or added after the last deploy: check them, then `npx vercel --prod` |
| Email switches disabled in Settings | `VITE_EMAIL_NOTIFICATIONS` isn't `true` in that build: set it and rebuild/redeploy |
| Alerts in the app but no email | Toggle off, recipient isn't your Resend address (when using `onboarding@resend.dev`), cron stopped, or the Resend limit was reached: check `email_error` and the cron query |
| Manual send returns `Unauthorized` | `CRON_SECRET` and the Vault copy differ |
| Sign-up / reset emails not arriving | Built-in Supabase mailer limits: check spam, wait, or configure custom SMTP |
| `npx vercel`: "No existing credentials found" | Run `npx vercel login` first |
| `git push` rejected "(fetch first)" | The remote has commits you don't have (e.g. GitHub starter files): `git pull origin main --allow-unrelated-histories --no-rebase`, or `git push --force` if the remote only has starter files |
| `git push` 403 / wrong account | Remove `git:https://github.com` entries in Windows Credential Manager and push again; use `https://<username>@github.com/<username>/<repo>.git` as the remote |

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` | Type-check + production build to `dist/` |
| `npm run preview` | Serve the production build locally (port 4173) |
| `npm test` | Run the unit/integration test suite |
| `npm run typecheck` | TypeScript only |

## Testing

`npm test` runs 76 tests:

- **money:** decimal-safe parsing, round-tripping, rounding, division by zero
- **finance:** account balances incl. transfers, refunds and negative balances; per-currency totals; income/expense/net/savings rate; zero-income periods; time series; budget periods (monthly, mid-month anchor, weekly, custom); budget spent/remaining/utilization/status; no double counting; goal progress and required monthly saving; insights only from real data
- **recurrence:** month-end anchoring, next occurrence, end dates, upcoming lists
- **csv:** import validation with line-numbered errors, sign inference, duplicate detection, formula-injection-safe export, export-to-import round trip
- **localRepo:** registration/login/password change, **user data isolation**, transaction CRUD updating balances, validation of category kind, transfer shape and currency, all-or-nothing bulk import, recurring de-duplication, goal transfers not counted as expenses, category reassignment, notification de-duplication, demo seed/clear, account deletion
- **alerts:** threshold keys per budget period, preferences, milestones, monthly summary

`supabase/tests/rls_isolation.sql` checks database-level isolation (cross-user reads, writes and foreign keys, self-transfers, and anonymous access). It passed on the live project.

Manual browser QA against the production build covered: registration and validation, demo seeding, adding an expense (balance and expenses change by exactly the amount), adding a transfer (no change to totals), confirming an overdue recurring payment, all 10 pages rendering with no console errors, dark-mode contrast of every dropdown, staged profile saving, and a 375 px mobile layout with no horizontal overflow. The Edge Function is not covered by automated tests; verify it with the manual send in the email setup.

## Security

- Supabase Auth handles password hashing, sessions (PKCE flow) and token refresh.
- **RLS on every table**: `user_id = auth.uid()` for select/insert/update/delete. Anonymous users have no table access.
- **Composite foreign keys** `(id, user_id)` stop a row from referencing another user's account, category or goal, even if a policy were misconfigured.
- Triggers enforce category kind, same-currency transfers and locked account currency. CHECK constraints enforce amounts, enums, lengths and date order.
- RPC functions are `SECURITY INVOKER` (they run under the caller's RLS), except `delete_my_account()`, which is `SECURITY DEFINER` with a fixed `search_path` and only ever deletes `auth.uid()`. `generate_scheduled_notifications()` is executable only by the service role and cron.
- Signed-in users can update only `read_at` on notifications, so email delivery bookkeeping can't be tampered with from the browser.
- The email function rejects requests without the correct `x-cron-secret`. Resend and cron secrets live in Supabase function secrets and Vault, never in the frontend or Git.
- Client-side Zod validation mirrors the server rules. CSV export neutralises spreadsheet formula injection. No `dangerouslySetInnerHTML`. Email content is HTML-escaped. Search input is sanitised before it reaches PostgREST filters.
- Login errors do not reveal whether an email exists.
- Local demo mode hashes passwords with PBKDF2 (210k iterations), but the data sits unencrypted in localStorage. Use it only for evaluation.

## Known limitations

- **No exchange rates.** Multi-currency balances are shown separately and never converted. Cross-currency transfers are not supported.
- **Recurring transactions need manual confirmation.** Reminders are automatic, but posting is not.
- **Push notifications are not implemented.** Alerts are in-app and email. Budget and goal alerts are created when the app loads data after a change; due-payment reminders and monthly summaries are also created by the daily server job.
- **Single-owner email by default.** With `onboarding@resend.dev` and Supabase's built-in mailer, only the project owner receives emails (see [Multiple users](#multiple-users)).
- **Dashboard user deletion** needs the SQL pre-step above (foreign keys use `ON DELETE RESTRICT`).
- **Free-plan behaviour:** Supabase pauses after 7 idle days and has no backups.
- **Sessions:** Supabase does not expose other devices' sessions to the browser, so the app shows the current session and offers "Sign out everywhere".
- **Avatars** are resized to 128 px and stored as a data URL in `profiles.avatar_url`.
- Analytics load the user's full transaction list into the browser (fine for personal volumes). The transaction table itself is paginated server-side.
- No end-to-end (Playwright) tests yet; browser QA was manual.

## Demo data

"Explore with demo data" (or Settings > Data > Load demo data) generates about 6 months of fictional activity: 5 accounts (including a EUR wallet), salary, rent, bills, subscriptions, groceries, dining, a trip, a refund, credit-card payoffs as transfers, 7 monthly budgets, 4 savings goals and 8 recurring schedules. Every demo row is flagged `is_demo` and shows a **DEMO** badge. Remove it any time from Settings; your own records are kept.
