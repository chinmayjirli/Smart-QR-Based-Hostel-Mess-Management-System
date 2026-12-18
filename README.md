# Hostel / College Mess Management Web App

A responsive, installable Progressive Web App (PWA) for managing a single college/hostel mess — built with **Next.js (App Router, strict TypeScript)**, **Tailwind CSS**, **Prisma**, and **Supabase PostgreSQL**.

Designed for **1,000–2,000 students** and preloaded with a **50-student, 30-day realistic demo dataset**, while running strictly on free-tier infrastructure (**Vercel + Supabase PostgreSQL & Private Storage + Gmail SMTP + Cloudflare Turnstile**).

---

## Key Features

### Student Portal

- **OTP Registration & Secure Login**: Email verification OTP (Gmail SMTP via Nodemailer, console fallback in local dev/tests), password strength + `bcryptjs`, Cloudflare Turnstile bot protection, 30-day HttpOnly trusted browser cookies, encrypted phone numbers (AES-256-GCM), EXIF-stripped WebP photo upload.
- **Veg Menus & Meal Cancellations**: 7-day responsive veg menu (daily overrides + weekly template + multi-day cycle), strict IST cut-off cancellations, automatic capped refund credits in integer paise, one-click un-cancel before cut-off, emergency 60-minute window on admin menu edits.
- **Rotating Anti-Screenshot QR Pass (`/qr`)**: One-time QR pass per meal rotating every **30 seconds** (`HMAC-SHA256`, +5s/-3s boundary tolerance), synced to server time. Includes `DEMO_MODE=true` support to preview live passes prior to cut-off during presentations.
- **Guest Meals, Ratings, Complaints & Offline Menu**: Pre-book guest QR passes (before 2h guest cut-off), rate served meals, file complaints, and view `/menu-offline` even during temporary network/server downtime.

### Admin Portal

- **Dashboard & Approval Queue (`/admin`, `/admin/students`)**: Pending student queue (>24h highlighted), concurrent-safe approvals (`409` protection), monotonic non-reused `MESS-0001` ID sequence, reject-and-release-USN, void/edit approval, mid-plan leave, suspend/unsuspend, early renewal extending from `endDate`, multi-admin management (last admin protected).
- **Live Camera & Manual Scanner (`/admin/scanner`)**: Atomic one-time serve check (`VALID`, `ALREADY_SERVED`, `TOO_EARLY`, `OUTSIDE_WINDOW`, `CANCELLED`, `REVOKED`, `PLAN_EXPIRED`, `SUSPENDED`, `INVALID` screenshot rejection), live photo thumbnail verification, manual `MESS-XXXX` lookup/serve with mandatory audit reason, walk-in cash/UPI guest recording.
- **Analytics, Recharts & Exports (`/admin/reports`)**: `1 Day`, `3 Months (90d)`, `6 Months`, `12 Months`, and custom IST ranges; `Student-wise`, `Meal-wise`, and `Day-wise` views; Recharts bar charts; deterministic template-based text insights; **Excel (`.xlsx`)**, lightweight **PDF**, and **streaming CSV** exports; guest fee summary & term-end refund lists.
- **Meal Preparation Planner (`/admin/ai-helper`)**: Calculates exact kitchen ingredient quantities from **live eligible student meal bookings** in PostgreSQL (`getMealCountsAndEnsureSnapshot`, excluding cancelled, suspended, and duplicate bookings) and structured `APPROVED` recipes. Keeps `Eligible Bookings`, `Prebooked Guests`, and `Walk-In Buffer` separately visible (`Recommended Total Portions`), forces closed meals to zero demand, performs 100% deterministic server-side scaling with automatic `g -> kg` conversion while preserving `ml`/`l`, `pcs`, `tsp`, and `tbsp` without AI arithmetic, and supports inline recipe approval for unapproved recipe drafts.
- **PWA, Offline Snapshots & Food-Themed Responsive UI**: Installable Progressive Web App (`manifest.webmanifest`, `public/sw.js`) with dismissal cooldown, iOS guidance, permanent Settings install cards, strictly 24-hour non-sensitive local dashboard/menu snapshots cleared on logout, and optimized local food-themed WebP backgrounds (`public/images/backgrounds/*.webp`) + dish thumbnails (`public/images/dishes/*.webp`).
- **Security & Operations**: Deny-all RLS policies on every table (`0001_init`–`0012_meal_waste_logs`), insert-only `audit_log` PostgreSQL trigger, CSP/security headers, CSRF same-origin middleware, rate limits/lockouts in PostgreSQL, daily encrypted GitHub Actions backups, and a single daily keep-alive ping (`vercel.json`).

---

## Architecture

- `src/app/api/**` — Thin API route handlers: Zod input validation, session/RBAC enforcement, service invocation, centralized error formatting (`handleApiError`).
- `src/services/**` — Pure business rules, IST calendar arithmetic (`src/lib/time/ist.ts`), integer paise arithmetic (`src/lib/money/paise.ts`), transactions, audit logging.
- `src/repositories/**` — Prisma database queries, row-level conditional updates, PostgreSQL constraints & sequences.
- `src/instrumentation.ts` & `src/lib/env.ts` — Startup environment validation failing fast with explicit missing/invalid variable names.

---

## Recommended Screenshots to Capture (For Project Report / Viva)

1. `/` — Public home page showing today's veg menu on Desktop (1280px) & Mobile (375px).
2. `/register` & OTP Verification — Student registration form with photo upload + Turnstile.
3. `/admin` — Admin dashboard with pending >24h highlight, today's meal counts, and expiring plans.
4. `/admin/students` — Pending approval modal showing assigned `MESS-0001` ID and photo thumbnail.
5. `/meals` — Student 7-day menu with active cancel/un-cancel buttons and ₹ refund credit balance.
6. `/qr` — Live student rotating QR pass showing the 30-second countdown timer.
7. `/admin/scanner` — Camera/manual scanner showing `VALID` (with student photo) vs `ALREADY_SERVED` / `INVALID` screenshot rejection.
8. `/admin/reports` — Recharts bar chart, deterministic text insights, `"Data available: 30 days"`, and Excel/PDF/CSV buttons.
9. `/admin/ai-helper` — Meal Preparation Planner showing live student booking count, separate walk-in buffer, and deterministic `kg`/unit ingredient breakdown.
10. `/admin/audit-log` — Immutable audit trail table.

---

## Setup & Deployment Summary

1. **Create Dev & Prod Supabase Projects**: Use Transaction Pooler (`port 6543`, `?pgbouncer=true&connection_limit=1`) for `DATABASE_URL` and Direct (`port 5432`) for `DIRECT_URL`; create a **private** storage bucket `student-photos`. (Full guide: [docs/deploy-guide.md](docs/deploy-guide.md))
2. **Vercel Build Command**: Set Build Command to `npx prisma generate && npm run build` (or ensure `prisma generate` runs postinstall) so `@prisma/client` is initialized in serverless bundles.
3. **Configure `.env.local`**:
   ```bash
   cp .env.example .env.local
   openssl rand -hex 32   # SESSION_SECRET
   openssl rand -hex 32   # PHONE_ENCRYPTION_KEY (64 hex chars)
   ```
3. **Install, Migrate, and Seed**:
   ```bash
   npm install
   npx prisma generate
   npx prisma migrate deploy
   npm run db:seed        # creates initial admin + plans + meal settings + 14-day menu + sample recipes
   npm run db:demo-seed   # optional non-prod only: loads 50 students + 30 days of demo history
   ```

---

## Verification & Utility Commands

```bash
npm run dev               # Start local development server
npm run lint              # ESLint (--max-warnings 0)
npm run format:check      # Prettier formatting verification
npm run typecheck         # TypeScript strict check (tsc --noEmit)
npm test                  # Vitest unit & component tests (50 suites)
npm run test:integration  # Real Embedded PostgreSQL tests (migrations, triggers, concurrency, live booking counts)
npm run test:e2e:full     # Playwright desktop + mobile end-to-end journeys
npm run test:load         # 15-student concurrency benchmark against production `next start`
npm run build             # Production Next.js build
npm run email:test -- you@example.com               # Send one manual test email using current env
npm run smoke-test -- https://<your-app>.vercel.app   # Post-deploy health & security-header smoke check
```

## Documentation Index

- [docs/deploy-guide.md](docs/deploy-guide.md) — Step-by-step Supabase + Vercel + Gmail SMTP + Turnstile deployment
- [docs/demo-script.md](docs/demo-script.md) — 10-minute presentation walkthrough with exact clicks & dummy accounts
- [docs/viva-questions.md](docs/viva-questions.md) — 32 viva/guide Q&As grounded in the implementation
- [docs/limitations-and-future-work.md](docs/limitations-and-future-work.md) — Current scope & planned extensions
- [docs/decisions.md](docs/decisions.md) — Recorded defaults & engineering decisions
- [docs/pen-test-checklist.md](docs/pen-test-checklist.md) — Security verification checklist
- [docs/backup-restore.md](docs/backup-restore.md) — Encrypted backup & restore runbook
- [docs/scaling-notes.md](docs/scaling-notes.md) — 1,000–2,000 student scaling notes
- [docs/final-test-checklist.md](docs/final-test-checklist.md) — Pre-demo automated & manual checks
