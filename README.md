# SpendGood: Personal Finance & Budget Tracker

A personal finance web app for tracking income and expenses, budgeting, saving toward goals, and understanding spending habits. It is built for real use: data persists, authentication is real, and every figure on screen is calculated from your own transactions.

- **Production backend:** Supabase (PostgreSQL + Auth + Row Level Security)
- **Zero-config demo:** with no Supabase credentials, the app runs in **Local demo mode**, storing data in the browser's localStorage behind the same repository interface and business rules. It is clearly labelled in the UI and is **not** secure storage.

## Features

| Module | What it does |
|---|---|
| Dashboard | Total balance (per currency), income, expenses, net cash flow, savings rate and budget use, each with change vs the previous period and a sparkline. Income-vs-expenses chart (W/M/Q/Y), clickable category donut that drills into transactions, recent transactions, budget overview, goals, and data-driven insights |
| Transactions | Add / edit / duplicate / delete / view details. Search, filter (date, type, category, account, payment method, min/max amount), sort, paginate (server-side in Supabase mode). CSV import with preview, validation, per-row errors and duplicate detection. CSV export (filtered or all) |
| Budgets | Weekly, monthly (recurring from a start date) or custom-range budgets per category or for all expenses. Spent / remaining / utilization, 4-level status, previous-period comparison, 6-period trend, top categories vs last month |
| Categories | 15 default expense and 7 default income categories. Custom categories with icon and colour. Spending per category. Deleting a category that is in use requires reassigning its records (done atomically) |
| Savings Goals | Target, date, linked account. Add / withdraw (optionally as a real transfer between accounts), required monthly saving, milestones, mark complete, archive, full history |
| Accounts | Cash, checking, savings, bank, wallet, credit card, investment. Balances are derived from opening balance + transactions (audit trail). Transfers, archive/restore, per-account transactions |
| Recurring | Daily → yearly schedules, upcoming list (30 days, overdue flagged), confirm (creates the transaction once per occurrence), skip, pause/resume, cancel, reactivate |
| Reports | Cash flow, income, expenses, savings, budget performance. Date presets or custom range; account, category and currency filters; CSV export; print layout |
| Notifications | Budget 70/90/100% and period-ending alerts, due/overdue payments, goal milestones, monthly summary. Unread badge, mark read / all read, delete, per-type in-app and **email** preferences. De-duplicated by a unique key in the database. Email via a Supabase Edge Function + Resend |
| Settings | Profile and avatar, currency, date format, week start, default dashboard period, light/dark/system theme, notification preferences, export all data (JSON) and transactions (CSV), import, load/reset/remove demo data, delete account, change password, sign out / sign out everywhere |
| Auth | Register, log in, log out, forgot/reset password (email via Supabase), protected routes |

## Technology stack

| Layer | Choice |
|---|---|
| Frontend | React 18, TypeScript (strict), Vite 5 |
| Styling | Tailwind CSS 3, shadcn/ui-style components on Radix primitives, Lucide icons |
| Data fetching | TanStack Query. Every mutation invalidates the cache, so all screens update together |
| Forms / validation | React Hook Form + Zod (client); CHECK constraints, composite FKs and triggers (server) |
| Charts | Recharts |
| Dates / CSV / toasts | date-fns, PapaParse, Sonner |
| Backend | Supabase: PostgreSQL, Supabase Auth, Row Level Security, SQL functions (RPC) |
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
supabase/
  migrations/     Schema, constraints, triggers, RLS policies, RPC functions
  tests/          rls_isolation.sql
docs/CALCULATIONS.md  Financial rules and formulas
```

Business rules are written once in `src/lib` and enforced again in PostgreSQL (constraints, triggers, RLS), so a modified client cannot bypass them.

## Getting started

### 1. Prerequisites
- Node.js 20+ (tested on Node 26)
- A Supabase project (free tier is fine) for secure multi-user use. Optional for a local demo.

### 2. Install and run (local demo mode)
```bash
npm install
npm run dev          # http://localhost:5173
```
Register any account (it is stored only in this browser), then click **Explore with demo data**.

### 3. Connect Supabase (recommended)
1. Create a project at https://supabase.com.
2. **Apply the database migrations**, in order. Either:
   - **SQL editor:** paste and run `supabase/migrations/20261119000001_schema.sql`, then `20261119000002_rls_and_functions.sql`, or
   - **Supabase CLI:** `supabase link --project-ref <ref>` then `supabase db push`.
3. **Auth settings** (Dashboard → Authentication):
   - *URL Configuration:* set **Site URL** to your app URL (e.g. `http://localhost:5173` for development) and add `http://localhost:5173/reset-password` and `https://<your-domain>/reset-password` to **Redirect URLs**.
   - *Providers → Email:* enabled. Keep "Confirm email" on for production. Users must click the confirmation link before logging in.
   - For production email volume, configure custom SMTP (Supabase's built-in mailer is rate-limited).
4. Create `.env.local` from the template:
   ```bash
   cp .env.example .env.local
   # VITE_SUPABASE_URL=https://<ref>.supabase.co
   # VITE_SUPABASE_ANON_KEY=<anon public key>
   ```
5. `npm run dev`. The "Local demo mode" banner disappears and data is stored in PostgreSQL.
6. *(Recommended)* Run `supabase/tests/rls_isolation.sql` in the SQL editor. It creates two throwaway users, checks that neither can read or modify the other's data, and rolls back.

### Environment variables

| Variable | Required | Description |
|---|---|---|
| `VITE_SUPABASE_URL` | for Supabase mode | Project URL |
| `VITE_SUPABASE_ANON_KEY` | for Supabase mode | Public anon key. Safe in the browser **only because** every table has RLS |
| `VITE_ALLOW_LOCAL_MODE` | no (default `true`) | Set to `false` in production so a missing config shows an error instead of falling back to local mode |

Never put the `service_role` key in a `VITE_` variable: anything prefixed `VITE_` is bundled into the frontend.

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` | Type-check + production build to `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm test` | Run the unit/integration test suite |
| `npm run typecheck` | TypeScript only |

## Testing

`npm test` runs 76 tests:

- **money:** decimal-safe parsing, round-tripping, rounding, division by zero
- **finance:** account balances incl. transfers, refunds and negative balances; per-currency totals; income/expense/net/savings rate; zero-income periods; time series; budget periods (monthly, mid-month anchor, weekly, custom); budget spent/remaining/utilization/status; no double counting; goal progress and required monthly saving; insights only from real data
- **recurrence:** month-end anchoring, next occurrence, end dates, upcoming lists
- **csv:** import validation with line-numbered errors, sign inference, duplicate detection, formula-injection-safe export, export→import round trip
- **localRepo:** registration/login/password change, **user data isolation**, transaction CRUD updating balances, validation of category kind, transfer shape and currency, all-or-nothing bulk import, recurring de-duplication, goal transfers not counted as expenses, category reassignment, notification de-duplication, demo seed/clear, account deletion
- **alerts:** threshold keys per budget period, preferences, milestones, monthly summary

`supabase/tests/rls_isolation.sql` checks database-level isolation (cross-user reads, writes and foreign keys, and anonymous access).

Manual QA done in a browser against the production build: registration and validation, demo seeding, adding an expense (balance and expenses change by exactly the amount), adding a transfer (no change to totals), confirming an overdue recurring payment, all 10 pages rendering with no console errors, and a 375 px mobile layout with bottom navigation and no horizontal overflow.

## Email notifications

Emails are sent by the Supabase Edge Function `supabase/functions/send-notification-emails` through [Resend](https://resend.com) (free plan: 3,000 emails/month, 100/day). Users opt in per alert type under Settings → Notification preferences; email is off by default.

How it works:
1. The app (or the daily database job `generate_scheduled_notifications()`) inserts a notification. Duplicates are blocked by the `(user_id, dedupe_key)` unique key.
2. Every 5 minutes, pg_cron calls the Edge Function, which emails up to 50 pending notifications whose type the owner has enabled. Each row is marked `sent`, `skipped` or `failed` so nothing is emailed twice. Failures caused by rate limits or server errors are retried on the next run; notifications older than 48 hours are skipped rather than sent late.
3. Every day at 07:00 UTC, the job also creates due-payment reminders and last month's summary, so these arrive even if the user hasn't opened the app.

Setup (about 10 minutes):
1. Apply migration `20261120000003_email_notifications.sql` (it is included in `supabase db push`).
2. In Resend, create an API key and verify a sending domain. Before a domain is verified, Resend only delivers to your own account address.
3. Set the function secrets and deploy:
   ```bash
   supabase secrets set RESEND_API_KEY=re_xxx EMAIL_FROM="SpendGood <alerts@yourdomain.com>" APP_URL=https://your-app-url CRON_SECRET=$(openssl rand -hex 32)
   supabase functions deploy send-notification-emails --no-verify-jwt
   ```
4. Copy `supabase/cron/schedule_email_jobs.example.sql` to `schedule_email_jobs.sql` (git-ignored, because it will hold your secret), fill in the two placeholders (function URL and the same CRON_SECRET), then run it once in the SQL editor.
5. Set `VITE_EMAIL_NOTIFICATIONS=true` in the frontend environment and redeploy. Without this the Settings page shows that email isn't configured, and the email switches stay disabled.
6. To test, turn on an email toggle and trigger an alert (for example, push a budget past 70%). Within 5 minutes, check `select type, email_status, email_error from notifications order by created_at desc;`.

Password-reset and sign-up confirmation emails are separate: Supabase Auth sends those. For production, point Supabase Auth at custom SMTP (Resend provides SMTP credentials too).

## Deployment

The app is a static SPA, so any static host works.

**Vercel:** import the repo. Framework preset Vite, build `npm run build`, output `dist`. Add `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and `VITE_ALLOW_LOCAL_MODE=false`. `vercel.json` provides SPA rewrites and security headers.

**Netlify:** build `npm run build`, publish `dist`, same env vars. `public/_redirects` handles SPA routing.

After deploying, add `https://<your-domain>` as the Supabase **Site URL** and `https://<your-domain>/reset-password` to **Redirect URLs**.

## Security

- Supabase Auth handles password hashing, sessions (PKCE flow) and token refresh.
- **RLS on every table**: `user_id = auth.uid()` for select/insert/update/delete. Anonymous users have no table access.
- **Composite foreign keys** `(id, user_id)` stop a row from referencing another user's account, category or goal, even if a policy were misconfigured.
- Triggers enforce category kind, same-currency transfers and locked account currency. CHECK constraints enforce amounts, enums, lengths and date order.
- RPC functions are `SECURITY INVOKER` (they run under the caller's RLS), except `delete_my_account()`, which is `SECURITY DEFINER` with a fixed `search_path` and only ever deletes `auth.uid()`.
- Client-side Zod validation mirrors the server rules. CSV export neutralises spreadsheet formula injection. No `dangerouslySetInnerHTML`. Search input is sanitised before it reaches PostgREST filters.
- Login errors do not reveal whether an email exists.
- Local demo mode hashes passwords with PBKDF2 (210k iterations), but the data sits unencrypted in localStorage. Use it only for evaluation.

## Known limitations

- **No exchange rates.** Multi-currency balances are shown separately and never converted (by design, see the spec). Cross-currency transfers are not supported.
- **Recurring transactions need manual confirmation.** No background job posts them automatically. Adding one would need a Supabase Edge Function on a cron schedule (`pg_cron`) that calls `complete_recurring`.
- **Email notifications need setup** (see *Email notifications*); until then they are in-app only. Push notifications are not implemented. Budget and goal alerts are created when the app loads data after a change; due-payment reminders and monthly summaries are also created by the daily server job.
- **Sessions:** Supabase does not expose other devices' sessions to the browser, so the app shows the current session and offers "Sign out everywhere".
- **Avatars** are resized to 128 px and stored as a data URL in `profiles.avatar_url`. Switching to Supabase Storage is a small change if larger images are needed.
- Analytics load the user's full transaction list into the browser (fine for personal volumes, tens of thousands of rows). The transaction table itself is paginated server-side.
- No end-to-end (Playwright) tests yet; browser QA was manual.

## Demo data

"Explore with demo data" (or Settings → Data → Load demo data) generates about 6 months of fictional activity: 5 accounts (including a EUR wallet), salary, rent, bills, subscriptions, groceries, dining, a trip, a refund, credit-card payoffs as transfers, 7 monthly budgets, 4 savings goals and 8 recurring schedules. Every demo row is flagged `is_demo` and shows a **DEMO** badge. Remove it any time from Settings; your own records are kept.
