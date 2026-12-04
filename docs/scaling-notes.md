# Scaling Notes (1,000–2,000 Students) (`docs/scaling-notes.md`)

This single-mess architecture is built on Vercel Hobby + Supabase PostgreSQL free/pro tiers and scales cleanly from the 15-student demo to 1,000–2,000 students with the following operational practices:

1. **90-Day Row Roll-Up for `qr_passes` & `cancellations`**:
   - At 2,000 students × 3 meals/day = 6,000 QR/cancellation rows/day (~540,000 rows per 90 days).
   - Every quarter, aggregate `qr_passes` and `cancellations` older than 90 days into monthly per-student/per-meal summary snapshots, then archive or purge raw rows older than 90 days to stay well under Supabase free-tier 500 MB storage and keep report queries sub-50 ms.
2. **20 KB Thumbnails & Cache Headers**:
   - `sharp` compresses uploaded photos into ~20 KB WebP thumbnails (used in approval queue, student directory, and QR scanner) and ~150 KB full images, stripping EXIF/GPS metadata.
   - Storage objects use `Cache-Control: max-age=31536000` (`immutable`) so repeated counter scans reuse browser cache instead of re-downloading images.
3. **Database Connection Pooling (`PgBouncer`)**:
   - Serverless Next.js functions on Vercel must always use Supabase's **Transaction Pooler** (`DATABASE_URL` port `6543` with `?pgbouncer=true&connection_limit=1`) to prevent exhausting PostgreSQL connection limits during peak meal rush. `DIRECT_URL` (port `5432`) is used strictly for Prisma migrations and `pg_dump` backups.
4. **Email Volume & Batch Onboarding (Brevo 300/day Free Limit)**:
   - Brevo's free tier allows 300 emails/day. `notification.service.ts` tracks daily transactional email counts and reserves 50+ emails/day of headroom exclusively for OTP logins/resets.
   - For semester-start onboarding of 1,000–2,000 students, either stagger registration batches across days, enable a secondary SMTP/API fallback provider (e.g. Resend/Mailjet behind `EmailProvider`), or upgrade Brevo during onboarding week.
5. **~200 Concurrent Users Load Strategy**:
   - During lunch rush (12:30–1:30 PM IST), up to ~200 students open `/qr` simultaneously while 1–3 scanners call `/api/admin/scanner/scan`.
   - Because `/qr` rotates tokens **locally on the phone** every 30s using the pass `secret` + server time offset, students make only **1 API call per meal** (`POST /api/student/qr`) rather than polling every 30s!
   - Combined with indexed lookups (`qr_passes_code_key`, `student_id_meal_date_meal_type`), 200 concurrent users remain lightweight on serverless + PgBouncer. Run `npm run test:load` against a local production build to benchmark concurrency before major releases.
