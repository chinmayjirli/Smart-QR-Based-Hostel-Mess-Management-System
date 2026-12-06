# MessMate — Project Status

**Branch:** `main`
**Database Schema:** Migrations `0001_init` through `0004_reg_notifications_settings` applied.

## Completed Milestones

1. **Core Platform & Security Foundation (Phases 1–4)**:
   - Student registration with AES-256-GCM encrypted phone, signed short-lived private photo URLs, bcrypt password hashing, 6-digit hashed email OTP (`5m` expiry, `60s` cooldown, max `3` attempts, max `5/hr`), immutable `audit_log` PG triggers, row-level security, and concurrency-safe `MESS-XXXX` approval sequence.
   - Rotating TOTP/HMAC meal QR passes (`v1.`, `30s` rotation + grace), atomic single-serve scanner (`VALID` / `ALREADY_SERVED` / window & suspension checks), IST calendar cut-offs, integer-paise refundable meal cancellations, guests, complaints, ratings, offline menu PWA cache, and CSV/Excel/PDF reporting.

2. **Gmail SMTP Migration**:
   - Replaced Brevo with Nodemailer Gmail SMTP (`src/lib/email/`) with `console` fallback in dev/tests, space-stripping Google App Password validation, `email_logs` daily quota budgeting (`400` notifications / `480` total), and `/api/health` mail status reporting.

3. **Registration Streamlining, Live Admin Notifications, Pending Auto-Dashboard & Route Guards**:
   - `/register` streamlined (no re-enter email or meal plan selection), password eye toggle (`PasswordInput`) on all auth/reset pages, domain typo hint (`getEmailTypoSuggestion`), OTP step `"Change email"` draft correction flow, and silent Turnstile dev bypass.
   - Admin approval plan selector defaulting from `meal_settings.default_plan_type` (`MONTHLY` / `DAILY`), optional `email_admin_on_new_reg` toggle in `/admin/settings`.
   - `/pending` waiting screen (`GET /api/student/status`, 10s visibility-aware polling) with automatic transition to `/dashboard` once approved, plus student in-app notifications on approval/rejection.
   - In-app notifications (`GET/POST /api/admin/notifications`) + `AdminShell` bell dropdown, `"Mark all as read"`, title/sidebar pending badges, and 15s polling queue refresh.
   - Server-side DB-verified route guards across all auth, student, and admin layouts plus signed-in `/` Welcome CTA swap (`"Open dashboard"` + `"Sign out"`).
