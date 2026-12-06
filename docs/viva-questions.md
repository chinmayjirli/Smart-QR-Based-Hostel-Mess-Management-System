# Viva & Project Guide Q&A (`docs/viva-questions.md`)

32 likely questions from an academic guide or external examiner, with concise, codebase-accurate answers.

## 1. Architecture & Design

1. **What architecture pattern does the backend follow?**
   A 3-layer separation inside Next.js App Router: **Route Handlers (`src/app/api/**`)** handle Zod validation, session/RBAC, and centralized errors; **Services (`src/services/**`)** implement business rules, IST time, money math, transactions, and audit logging; **Repositories (`src/repositories/**`)** encapsulate Prisma/PostgreSQL queries.

2. **Why choose a monolithic Next.js App Router codebase instead of separate Express + React repos?**
   Zero CORS setup, shared strict TypeScript types/Zod schemas across client and server, native SSR + API routes deployed cleanly on Vercel Hobby free tier, and direct edge middleware security checks.

3. **How is the Progressive Web App (PWA) mobile experience implemented?**
   Responsive Tailwind + shadcn-style layouts (single-column stacked mobile cards + touch-sized buttons on `375px` viewports, multi-column tables/charts on desktop) plus `src/app/manifest.ts` and an offline cached menu route (`/menu-offline`) backed by `localStorage` and `/api/public/menu-cache`.

4. **Why store all dates and cut-offs in IST (`Asia/Kolkata`) without DST?**
   India uses a single constant `UTC+05:30` offset year-round (`src/lib/time/ist.ts`). Converting calendar `"YYYY-MM-DD"` dates + minute offsets explicitly to UTC instants avoids server-timezone bugs (Vercel runs in UTC while hostel meals operate in IST).

5. **Why is all money represented as integer paise (`Int`) instead of decimals/floats?**
   Floating-point binary representation introduces rounding drift (e.g., `0.1 + 0.2 !== 0.3`). Storing ₹1 as `100` paise in integer columns guarantees exact financial arithmetic and safe refund-cap comparisons.

---

## 2. Database & Stack Justification

6. **Why use both `DATABASE_URL` (port 6543) and `DIRECT_URL` (port 5432) for Supabase?**
   Serverless Vercel functions spin up concurrently; routing runtime queries through Supabase's PgBouncer Transaction Pooler (`port 6543`) prevents connection exhaustion. Prisma schema migrations (`prisma migrate deploy`) and `pg_dump` backups require advisory locks and session features, so they use `DIRECT_URL` (`port 5432`).

7. **Why use `bcryptjs` instead of native `argon2` or `bcrypt`?**
   `bcryptjs` runs purely in JS across Windows development machines and Vercel serverless Linux runtimes with zero native C++ addon compilation failures, while enforcing cost factor 12.

8. **Why use Recharts and `jspdf` / `exceljs` instead of Puppeteer headless Chrome for reports/PDFs?**
   Vercel Hobby limits serverless bundle size (~50 MB) and execution time. `jspdf` + `jspdf-autotable` and `exceljs` generate PDFs/Excels in pure JS in milliseconds without shipping a ~300 MB Chromium binary, and CSV exports stream via `ReadableStream`.

---

## 3. Security & Privacy Choices

9. **How is the database protected if a client-side bug ever tried to call Supabase directly?**
   The Supabase `SERVICE_ROLE_KEY` never leaves the server (`NEXT_PUBLIC_` is never used for it), AND migration `0002_rls_and_immutability` enables **Row-Level Security (RLS)** with deny-all default rules on every table for Supabase's `anon` and `authenticated` roles.

10. **How are student phone numbers protected at rest?**
    Phone numbers are encrypted with **AES-256-GCM** (`src/lib/security/crypto.ts`) using `PHONE_ENCRYPTION_KEY` (`iv:authTag:ciphertext`), never indexed or logged, and only decrypted server-side when authorized.

11. **How are uploaded student photos secured against XSS/polyglot uploads and unauthorized access?**
    Uploaded bytes are re-decoded and transcoded via `sharp` (`src/lib/storage/photo.ts`) into WebP (`~20 KB` thumbnail, `~150 KB` full), stripping EXIF/GPS metadata and rejecting non-images (like SVG/HTML). Files live in a private bucket (`Public OFF`) and are served via HMAC-signed short-lived links verified against the logged-in user's ownership or Admin role (`/api/files/photo`).

12. **How do you prevent IDOR (Insecure Direct Object Reference)?**
    All `/api/student/*` routes derive identity strictly from the verified HttpOnly HMAC session cookie (`requireAuth(Role.STUDENT)` -> `session.userId`) and never trust client-supplied `studentId` or `userId` query/body fields. Photo routes additionally verify path ownership.

13. **How do you prevent XSS, SQL Injection, and CSRF?**
    - **XSS**: React escapes rendered text by default; CSP (`next.config.ts`) disables `object-src`, `frame-ancestors`, and production `unsafe-eval`; CSV cells neutralize `=`, `+`, `-`, `@` formula injection.
    - **SQLi**: Prisma parameterized queries everywhere (no unparameterized SQL concatenation).
    - **CSRF**: `src/middleware.ts` enforces same-origin `Origin`/`Referer` checks on state-changing requests plus `SameSite=Lax; HttpOnly` session cookies.

14. **Why enforce email OTP on every Admin login while allowing Trusted Devices for Students?**
    Admin privileges (approvals, manual meal overrides, refunds, admin creation) have high blast radius. Students get convenience via 30-day HttpOnly signed trusted-device cookies, whereas Admins always complete password + fresh 6-digit OTP verification.

15. **How is the Audit Log guaranteed to be tamper-proof?**
    Application repositories only expose `insert()`, and PostgreSQL migration `0002_rls_and_immutability` installs a `BEFORE UPDATE OR DELETE` trigger (`prevent_audit_log_mutation()`) that raises an exception on any modification or deletion attempt.

16. **How is email enumeration blocked during login and password reset?**
    Failed login (unknown email vs wrong password) and password-reset requests always return identical generic responses, while IP/account rate-limiters + 15-minute account lockouts persist in the PostgreSQL `rate_limits` table across serverless cold starts.

---

## 4. Concurrency, Transactions & Time Logic

17. **What happens if two admins click "Approve" on the same pending student simultaneously?**
    `approvePendingStudent()` runs inside `prisma.$transaction` using a conditional `updateMany({ where: { id, approvalStatus: "PENDING" } })`. PostgreSQL row locking ensures only one transaction sees `count === 1`; the second sees `count === 0` and receives HTTP `409 Conflict`.

18. **How is a permanent unique `MESS-XXXX` ID assigned without reuse on void/rejection?**
    A PostgreSQL sequence (`mess_id_seq`) generates monotonic numbers formatted as `MESS-0001`. Even if an approval is later voided or a student is suspended, the sequence never decrements or reuses historical IDs. If an admin rejects and releases a USN, `usn` becomes `NULL` while `released_usn` retains the audit record.

19. **What prevents a student from eating twice by scanning their QR at two counters at the exact same millisecond?**
    `scanQrPass()` executes an atomic conditional update: `prisma.qrPass.updateMany({ where: { id: pass.id, status: "ISSUED" }, data: { status: "SERVED", ... } })`. PostgreSQL guarantees only one request flips `ISSUED -> SERVED`; the concurrent request gets `count === 0` and immediately returns `ALREADY_SERVED` with the serving timestamp.

20. **What if a student opens `/qr` simultaneously on both phone and laptop before a pass exists?**
    The unique constraint `@@unique([studentId, mealDate, mealType])` catches `P2002` in `issueOrGetStudentQrPass()` and safely fetches the winner's pass rather than throwing 500 or creating duplicates.

21. **Why didn't you use background cron jobs for plan expiry, grace periods, no-show marking, or count locking?**
    Vercel Hobby restricts cron jobs to once per day and adds operational drift risk. Instead, all time-dependent state (`ACTIVE -> GRACE -> EXPIRED`, `ISSUED -> NO_SHOW`, cut-off locks -> `MealSnapshot`) is derived **deterministically at read time** from IST timestamps. The single daily cron (`/api/cron/keep-alive` at `02:00 UTC`) only pings the database so Supabase's free tier stays awake.

---

## 5. QR Anti-Screenshot, Refunds & AI Logic

22. **How does the rotating QR code stop students from sharing screenshots?**
    The payload is `v1.<passCode>.<timeStep>.<hmacPrefix>`, rotating every **30 seconds** (`Math.floor(serverMs / 30000)`). Clients receive the pass secret once per meal and sync with `serverTimeMs - Date.now()`. The server scanner accepts only the current step, the previous step within the first **5 seconds** of a new boundary (camera lag tolerance), or the next step within the last **3 seconds**. Any screenshot older than 35 seconds is rejected as `INVALID — Expired QR code`.

23. **How do meal cut-offs and post-cancellation refunds work?**
    Cancellations require `now < cutoffUtc` (strictly `<`, so the exact cut-off second fails) unless within an active 60-minute emergency menu-change window or local `DEMO_MODE`. Each cancelled meal adds `refundValuePaise` capped at `totalFeePaid - totalRefundsAlreadyEarned`. Un-cancelling before cut-off resets `refundPaise = 0` and restores any revoked QR pass with fresh credentials. Settled refund records are locked from modification.

24. **What happens if a student is approved after a meal's cut-off or on their plan's final day?**
    `endDate` is inclusive (`endDate = addIstDays(startDate, durationDays - 1)`), so a student stays active through Dinner on their final day and during grace days (`+5` days). A student approved after a meal's cut-off can still generate a QR pass for that meal once approved (as long as the serving window has not ended).

25. **Why does Gemini only return single-serving ingredients instead of scaled batch weights?**
    LLMs are unreliable at arithmetic and prone to hallucinated scaling errors. Limiting Gemini to 1-serving structured JSON (validated by Zod: max 40 ingredients, `quantityPerServing <= 2000`, whitelisted units) lets deterministic TypeScript code multiply cleanly by `studentCount`, cache results, allow manual edits, and fall back gracefully if the free quota returns HTTP 429.

---

## 6. Free-Tier Scaling, Reliability & Testing

26. **How does a free-tier architecture handle 1,000–2,000 students and ~200 concurrent lunchtime users?**
    - Student QR rotation executes locally in the browser using HMAC-SHA256 (`webcrypto`), so 200 students make **only 1 `POST /api/student/qr` API call per meal** instead of polling every 30s.
    - Photo thumbnails are ~20 KB WebP with immutable cache headers.
    - PgBouncer pooling prevents connection starvation.
    - Raw `qr_passes` and `cancellations` older than 90 days can be rolled up into monthly snapshots (`docs/scaling-notes.md`).

27. **What happens if Gmail SMTP approaches its ~500 emails/day limit?**
    `src/lib/email/quota.ts` logs only email `purpose` and timestamp in `email_logs` (zero email addresses) and enforces a rolling 24-hour budget: notification emails stop at 400/day and fall back to in-app notifications, preserving priority headroom up to 480/day for OTP logins/resets (returning `"Email service is busy, please try again later"` if exhausted or if SMTP returns `550 5.4.5`).

28. **What automated testing proves correctness?**
    - **22 Vitest unit suites (62 tests)**: IST arithmetic, integer paise math, crypto, rotating QR boundaries, access control, pen-test checks, env validation.
    - **4 Real-PostgreSQL integration suites (14 tests)** via Embedded PostgreSQL: actual `0001_init` + `0002_rls_and_immutability` migrations testing concurrent approvals, double QR scans, DB triggers, unique constraints, refund math, 30-day demo seed reports, and all bug-bash edge cases.
    - **Playwright full E2E suite**: real Chromium desktop + mobile tests covering registration, OTP, admin approval, cancel/un-cancel, live QR, scanner verdicts, and reports.
    - **Load benchmark (`npm run test:load`)**: concurrent HTTP burst simulation against production `next start` + PostgreSQL.

29. **How are backups handled without paying for Supabase automated backups?**
    A scheduled GitHub Actions workflow (`.github/workflows/backup.yml`) runs daily using `pg_dump` over `DIRECT_URL`, exports storage manifests, encrypts the archive with AES-256 (`openssl` passphrase), and retains GitHub artifacts for 14 days, paired with `scripts/restore-backup.sh`.

30. **What if the internet/Vercel goes down right before serving time?**
    Students can open `/menu-offline` (cached in `localStorage` from `/api/public/menu-cache`) to view the week's veg menu, and mess staff can export the evening count roster CSV (`/api/admin/counts/evening-list`) before meal time as a printable backup check sheet.

31. **What are the two most important things to check manually after deploying to Vercel?**
    Run `npm run smoke-test -- https://<your-app>.vercel.app`, and scan a live `/qr` screen from a physical smartphone on `/admin/scanner` over HTTPS (since `navigator.mediaDevices.getUserMedia` requires HTTPS and real camera autofocus behavior cannot be verified purely in headless Chromium).

32. **Why require manual verification of payment offline instead of integrating Razorpay/Stripe?**
    Integrating live payment gateways requires KYC/business registration, webhook secret infrastructure, and fee overhead outside a college mini-project's free-tier scope; offline verification (cash/UPI reference recorded by admin with immutable audit trail) matches real hostel mess office workflows cleanly.
