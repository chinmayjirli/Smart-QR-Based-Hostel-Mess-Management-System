# Deployment Guide: Vercel Hobby + Dev & Prod Supabase (`docs/deploy-guide.md`)

## 1. Create Separate `dev` and `prod` Supabase Projects

Never share a database or storage bucket between development and production.

1. Create two Supabase projects: `mess-portal-dev` and `mess-portal-prod`.
2. In each project:
   - **Database Connection Strings**:
     - `DATABASE_URL`: Transaction Pooler (port `6543`) with `?pgbouncer=true&connection_limit=1`.
     - `DIRECT_URL`: Direct connection (port `5432`) for Prisma migrations and `pg_dump` backups.
   - **Private Storage Bucket**:
     - Go to **Storage -> New Bucket**, create `student-photos` with **Public bucket OFF**.
   - **API Keys**:
     - Copy `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (server-side only, never `NEXT_PUBLIC_`).

## 2. Configure Cloudflare Turnstile & Gmail SMTP (Production)

1. **Cloudflare Turnstile**:
   - Create a Turnstile widget in Cloudflare Dashboard -> add your production Vercel domain (`your-app.vercel.app`) and `localhost` (for dev widget or use Cloudflare test keys in `.env.local`).
   - Copy Site Key (`NEXT_PUBLIC_TURNSTILE_SITE_KEY`) and Secret Key (`TURNSTILE_SECRET_KEY`).
2. **Gmail SMTP (Google App Password)**:
   - Enable 2-Step Verification on the dedicated sender Gmail account (`GMAIL_USER`).
   - Generate a 16-character **Google App Password** (`GMAIL_APP_PASSWORD`, spaces optional) from Google Account -> Security -> App passwords.
   - Note: All outgoing emails always use `EMAIL_FROM_NAME <GMAIL_USER>` as both `From` and `Reply-To`. Personal Gmail accounts allow roughly 500 emails/day (guarded automatically at 400 notifications / 480 OTPs in `email_logs`).

## 3. Configure Environment Variables on Vercel

In Vercel Project Settings -> Environment Variables:

- Map **Preview / Development** variables to `mess-portal-dev`.
- Map **Production** variables to `mess-portal-prod`, and ensure:
  - `DEMO_MODE="false"` (MANDATORY in production!)
  - `EMAIL_DRIVER="gmail"`, `GMAIL_USER`, `GMAIL_APP_PASSWORD` (16-char Google App Password), and `EMAIL_FROM_NAME="Hostel Mess Portal"`.
  - `SESSION_SECRET` and `PHONE_ENCRYPTION_KEY` generated via `openssl rand -hex 32` (different values for dev vs prod).
  - `GEMINI_API_KEY` and `GEMINI_MODEL` are optional (only needed for backend `/api/admin/ai-*` endpoints; the `/admin/ai-helper` **Meal Preparation Planner** computes quantities 100% deterministically from PostgreSQL `APPROVED` recipes and live student booking counts). Keep `NVIDIA_ENABLED="false"` unless explicitly configuring NVIDIA NIM as a secondary fallback.
  - `CRON_SECRET` set (Vercel sends `Authorization: Bearer <CRON_SECRET>` to `/api/cron/keep-alive`).
  - **Vercel Build Command**: Set Build Command to `npx prisma generate && npm run build` so Prisma Client is generated during Vercel deployments.

## 4. Run Production Migrations & Seed First Admin

Run once from your machine pointing to production `DIRECT_URL` (or via a protected deploy step):

```bash
npx prisma migrate deploy
ADMIN_SEED_NAME="Mess Admin" ADMIN_SEED_EMAIL="admin@college.edu" ADMIN_SEED_PASSWORD="StrongPassword!" npm run db:seed
```

> Verify `/api/health` returns `{"ok":true,"database":"connected"}` and that all migrations (`0001_init` through `0012_meal_waste_logs`), RLS deny-all policies, and `audit_log` triggers are active. Never run `npm run db:demo-seed` on production (`assertDemoSeedAllowed` blocks it automatically).

## 5. Run Startup Check & Deployed Smoke Test

On server boot, `src/instrumentation.ts` runs `validateStartupEnv()`, failing fast with an explicit variable list if `DATABASE_URL` (pooled port `6543` / `?pgbouncer=true`), `DIRECT_URL`, `SESSION_SECRET`, `PHONE_ENCRYPTION_KEY`, `SUPABASE_*`, `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `TURNSTILE_*`, or `CRON_SECRET` are missing, or if `DEMO_MODE="true"` or `EMAIL_DRIVER="console"` is left set in Vercel production.

After deploying to Vercel, run the deployed smoke-test script from your workstation:

```bash
npm run smoke-test -- https://<your-app>.vercel.app
```

It verifies `/api/health` (`ok: true`, `database: connected`), `/`, `/register`, `/admin/login`, unauthenticated `401` lock on `/api/admin/students`, and all required security headers (`Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options`, `Strict-Transport-Security`, `Permissions-Policy`, and no `X-Powered-By`).

## 6. Backups & External Uptime Pinger

1. Add GitHub Repository Secrets (`PROD_DIRECT_URL`, `PROD_SUPABASE_URL`, `PROD_SUPABASE_SERVICE_ROLE_KEY`, `PROD_SUPABASE_BUCKET`, `BACKUP_ENCRYPTION_PASSPHRASE`) to enable `.github/workflows/backup.yml`.
2. Configure a free uptime pinger (e.g., UptimeRobot or BetterStack) to send a `GET` request to `https://<your-app>.vercel.app/api/health` every 5 minutes and alert via email on downtime.
3. `vercel.json` runs `/api/cron/keep-alive` once daily at `02:00 UTC` to keep the Supabase free-tier database active.
