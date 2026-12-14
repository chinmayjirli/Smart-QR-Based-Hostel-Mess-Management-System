# MessMate — Project Status

**Branch:** `main`
**Database Schema:** Migrations `0001_init` through `0009_realtime_outbox_and_complaint_status` applied.

## Completed Milestones

1. **Core Platform & Security Foundation (Phases 1–4)**:
   - Student registration with AES-256-GCM encrypted phone, signed short-lived private photo URLs, bcrypt password hashing, 6-digit hashed email OTP (`5m` expiry, `60s` cooldown, max `3` attempts, max `5/hr`), immutable `audit_log` PG triggers, row-level security, and concurrency-safe `MESS-XXXX` approval sequence.
   - Rotating TOTP/HMAC meal QR passes (`v1.`, `30s` rotation + grace), atomic single-serve scanner (`VALID` / `ALREADY_SERVED` / window & suspension checks), IST calendar cut-offs, integer-paise refundable meal cancellations, guests, complaints, ratings, offline menu PWA cache, and CSV/Excel/PDF reporting.

2. **Gmail SMTP Migration**:
   - Replaced Brevo with Nodemailer Gmail SMTP (`src/lib/email/`) with `console` fallback in dev/tests, space-stripping Google App Password validation, `email_logs` daily quota budgeting (`400` notifications / `480` total), and `/api/health` mail status reporting.

3. **Registration Streamlining, Live Admin Notifications, Pending Auto-Dashboard & Route Guards**:
   - `/register` streamlined (no re-enter email or meal plan selection), password eye toggle (`PasswordInput`) on all auth/reset pages, domain typo hint (`getEmailTypoSuggestion`), OTP step `"Change email"` draft correction flow, and silent Turnstile dev bypass.
   - Admin approval plan selector defaulting from `meal_settings.default_plan_type` (`MONTHLY` / `DAILY`), optional `email_admin_on_new_reg` toggle in `/admin/settings`.
   - `/pending` waiting screen (`GET /api/student/status`, visibility-aware polling) with automatic transition to `/dashboard` once approved, plus student in-app notifications on approval/rejection.
   - In-app notifications (`GET/POST /api/admin/notifications`) + `AdminShell` bell dropdown, `"Mark all as read"`, title/sidebar pending badges, and polling queue refresh.
   - Server-side DB-verified route guards across all auth, student, and admin layouts plus signed-in `/` Welcome CTA swap (`"Open dashboard"` + `"Sign out"`).

4. **Real 50-Student Demo Dataset, Truthful Status & Admin Sidebar Verification**:
   - Implemented deterministic service-backed `npm run demo:reset`, `npm run demo:seed`, and `npm run demo:verify` (`Clock` injection, 50 realistic demo students with 30-day history & 14-day future menus, reserved-domain email suppression).
   - Added non-production `DEMO_MODE` banner (`5s` live polling on admin & pending screens), newest-first pending queue ordering, DB-driven cancellation & expiry metrics on `/admin`, truthful `Live`/`Reconnecting` & DB health pills, fixed invalid HTML placeholder PNGs in `public/images/`, fixed subtitle word spacing, and added `/admin/students` pagination (`15/page`).
   - **Admin Sidebar Route Inventory (12 / 12 Present & Verified)**: All 12 navigation items in `ADMIN_NAV_ITEMS` (`/admin`, `/admin/scanner`, `/admin/counts`, `/admin/reports`, `/admin/ai-helper`, `/admin/menu`, `/admin/students`, `/admin/refunds`, `/admin/complaints`, `/admin/settings`, `/admin/admins`, `/admin/audit-log`) exist and were verified in headless Chromium against the 50-student seeded database with zero console errors, zero page errors, and zero broken images (`0` missing pages).

5. **Finalized 14-Day Hostel Mess Menu & 4-Week Rotation**:
   - Replaced placeholder menu data across `src/lib/menu/finalized-menu.ts`, `prisma/migrations/0007_finalized_14_day_menu`, `prisma/seed.ts`, and `prisma/demo-seed.ts` with the authoritative 14-day Breakfast/Lunch/Dinner menu across Cycle Week 1 & Cycle Week 2.

6. **Live Webcam Gate QR Scanner (`/admin/scanner`)**:
   - Upgraded `/admin/scanner` to live webcam scanning via `@yudiel/react-qr-scanner` (`next/dynamic` `ssr: false`), self-hosted `/wasm/zxing_reader.wasm`, route-scoped `Permissions-Policy: camera=(self)` solely on `/admin/scanner`, friendly browser/Windows camera recovery guides, strict track teardown, audio/vibration cues, DB-backed `Verified`/`Rejected`/`Pass Rate` and latest-20 `Recent Gate Scans` from immutable `scan_events` (`POST /api/admin/scan`, `120/min/admin` rate limit, `EXPIRED_CODE` screenshot distinction), and non-production `DEMO_MODE` walkthrough helpers (`Demo Gate Time`, `Reset today's scans`, `Scan from image`). See `docs/scanner-guide.md`.

7. **Full-App Real-Time Student <-> Admin Synchronization**:
   - Implemented transactional PostgreSQL outbox (`realtime_events`), server-authorized SSE stream (`GET /api/realtime/stream`), JSON missed-event sync (`GET /api/realtime/sync`), and shared `RealtimeProvider` + `ConnectionStatusPill` across `StudentShell`, `AdminShell`, `/pending`, `/dashboard`, `/menu`, `/meals`, `/qr`, `/guests`, `/complaints`, `/notifications`, `/admin`, `/admin/counts`, `/admin/menu`, `/admin/students`, `/admin/refunds`, `/admin/complaints`, `/admin/reports`, and `/admin/scanner`.
   - Added student complaint status tracking (`OPEN`, `IN_REVIEW`, `RESOLVED`) and admin responses (`POST /api/admin/complaints/[id]/status`, `GET /api/student/complaints`), admin meal reopening (`POST /api/admin/menu/reopen-meal`), and clickable IST notification bell dropdowns across both portals. See `docs/realtime-architecture.md`.
