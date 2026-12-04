# Hostel / College Mess Management Web App

A responsive, installable Progressive Web App (PWA) for managing a single college/hostel mess — built with Next.js (App Router, strict TypeScript), Tailwind CSS, Prisma, and Supabase PostgreSQL.

## Stack

- **Framework**: Next.js (App Router, TypeScript strict) on Vercel Hobby
- **UI**: Tailwind CSS + shadcn/ui-style components + React Hook Form + Zod
- **Database**: Supabase PostgreSQL via Prisma (`DATABASE_URL` pooler + `DIRECT_URL` direct)
- **Storage**: Supabase Private Storage (signed URLs, EXIF stripped via `sharp`)
- **Email OTP & Notifications**: Brevo Transactional Email API
- **Bot Protection**: Cloudflare Turnstile
- **AI Helper (Phase 3)**: Google Gemini Free Tier
- **Charts (Phase 3)**: Recharts
- **Testing**: Vitest + React Testing Library + Playwright

## Setup: Dev and Prod Supabase Projects

Use **two separate Supabase projects**: one for `dev` (local/preview) and one for `prod` (production).

### 1. Create Supabase Projects

1. Create a `mess-app-dev` project and a `mess-app-prod` project in Supabase.
2. In each project, go to **Project Settings -> Database -> Connection String**:
   - **Transaction Pooler (port 6543)**: Copy this for `DATABASE_URL` and append `?pgbouncer=true&connection_limit=1`.
   - **Direct / Session Connection (port 5432)**: Copy this for `DIRECT_URL` (used by Prisma migrations).
3. In each project, go to **Storage** and create a **private** bucket named `student-photos` (public access OFF).
4. Copy **Project URL** (`SUPABASE_URL`) and **Service Role Key** (`SUPABASE_SERVICE_ROLE_KEY`). Never expose `SUPABASE_SERVICE_ROLE_KEY` to the browser.

### 2. Configure Environment Variables

```bash
cp .env.example .env.local
```

Generate cryptographically random secrets:

```bash
openssl rand -hex 32   # use once for SESSION_SECRET
openssl rand -hex 32   # use once for PHONE_ENCRYPTION_KEY
```

### 3. Install, Migrate, and Seed

```bash
npm install
npx prisma generate
npx prisma migrate deploy
npm run db:seed
```

> **Production deployment**: Set all environment variables in Vercel (Production vs Preview environments mapped to prod vs dev Supabase projects), ensure `DEMO_MODE="false"`, and run `npx prisma migrate deploy` + `npm run db:seed` against production once.

## Development Commands

```bash
npm run dev           # Start local dev server
npm run lint          # Run ESLint (--max-warnings 0)
npm run format:check  # Check Prettier formatting
npm run typecheck     # Run TypeScript strict typecheck
npm test              # Run Vitest unit & integration tests
npm run test:e2e      # Run Playwright E2E tests
npm run build         # Production build
```

## Architecture

- `src/app/api/**` — Thin route handlers: Zod validation, session/RBAC check, call service, centralised error handler.
- `src/services/**` — Business rules, IST time calculations, integer paise arithmetic, transactions, audit logging.
- `src/repositories/**` — All Prisma queries and PostgreSQL constraints.
- `src/lib/**` — Shared utilities (`time/ist.ts`, `money/paise.ts`, crypto, OTP, Turnstile, Brevo, photo processing).
