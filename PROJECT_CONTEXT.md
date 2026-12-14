# MessMate — Project Context

Quick architectural & feature reference for onboarding, approval, notifications, email delivery, and route protection.

## 1. Student Registration (`/register`, `/api/auth/register`, `/api/auth/otp/verify`)

- **Form Fields (responsive 2-column grid -> single column on narrow mobile)**:
  1. `Full Name` (`name`) & `University Seat Number (USN)` (`usn`)
  2. `Hostel Room` (`roomNumber`) & `Phone Number` (`phone`, stored AES-256-GCM encrypted)
  3. `Email Address` (`email`) & `Password` (`password`, using `PasswordInput` with show/hide eye button)
  4. `Student Photo` (`photo`, WebP thumbnail + full image via sharp) + consent checkbox (`consentAccepted`)
- **Removed Fields**: `confirmEmail` ("Re-enter Email Address") and `preferredPlanType` are removed from UI, Zod validation (`src/lib/validation/auth.ts`), API, and student registration service.
- **Email Typo Protection**:
  - `src/lib/validation/email-typo.ts` (`getEmailTypoSuggestion`) displays a non-blocking `"Did you mean ...?"` suggestion link for common domain typos (e.g. `gmial.com`, `gamil.com`, `outlok.com`, `yaho.com`).
  - Step 2 (6-digit OTP verification) displays the exact email used and provides a `"Change email"` button returning to step 1 with form inputs preserved (`correctionToken` lets an unverified draft update their email/USN cleanly).
- **Turnstile**: `TurnstileWidget` renders when `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is configured and silently attaches `"dev-bypass-token"` in local/test runs without showing any `"test mode"` text.

## 2. Pending Screen & Approval Lifecycle (`/pending`, `/api/student/status`, `approval.service.ts`)

- **Student Home Routing**:
  - Verified students with `PENDING`, `REJECTED`, or `SUSPENDED` status are routed to `/pending` (server guards block `/dashboard`, `/menu`, `/meals`, `/qr`, `/guests`, `/notifications`, `/complaints` until `APPROVED`).
  - `/pending` renders `"Waiting for admin approval"`, student name/USN/room/email/photo, Sign out, a manual `"Check Approval Status"` button, and re-apply (`POST /api/student/reapply`) or suspension notice when `REJECTED`/`SUSPENDED`.
- **Automatic Dashboard Transition**:
  - `/pending` polls `GET /api/student/status` (`Cache-Control: no-store, no-cache, must-revalidate`) every `10s` with jitter (`NEXT_PUBLIC_PENDING_POLL_MS` overrideable in tests), pausing on `document.hidden` and polling on focus/visibility return.
  - Once `approvalStatus === "APPROVED"`, it displays `"You are approved! Your MESS ID is MESS-XXXX"` and navigates automatically to `/dashboard`.
- **Plan Selection at Approval**:
  - Admins pick the assigned `MessPlan` (`MONTHLY` or `DAILY`, defaulting from `meal_settings.default_plan_type`) when approving in `/admin` or `/admin/students`.
  - Approving or rejecting creates an in-app student `Notification` row (`type: "APPROVAL"` or `"REJECTION"`) inside the same Prisma transaction.

## 3. Admin Notifications & Live Polling (`AdminShell`, `/api/admin/notifications`)

- **Trigger**: `notifyActiveAdminsOfRegistration` (`src/services/notification.service.ts`) fires inside `registerStudent` and `reapplyRejectedStudent`, inserting a `Notification` row (`type: "NEW_REGISTRATION"`) for every active admin (`role: ADMIN`, `isActive: true`).
- **Optional Admin Email Alert**: Sent only when `meal_settings.email_admin_on_new_reg` is enabled in `/admin/settings` (default `false`) and daily notification email budget permits.
- **UI & Polling**: `AdminShell` (`src/components/layout/admin-shell.tsx`) polls `GET /api/admin/notifications` every `15s` (paused while `document.hidden`), shows unread count on the bell icon + latest 10 items + `"Mark all as read"`, updates `document.title` to `(N) Approvals · MessMate` and sidebar pending badge, pops an in-page `"New registration: <name>"` toast, and dispatches `"messmate:admin-queue-refresh"` so `/admin` refreshes its approval queue automatically.

## 4. Transactional Email (`src/lib/email/`)

- **Provider**: Gmail SMTP via Nodemailer (`smtp.gmail.com`, port `465`, `secure: true`, Node.js runtime, spaces stripped from `GMAIL_APP_PASSWORD`) behind a swappable provider interface (`EMAIL_DRIVER="gmail" | "console"`). Defaults to `"console"` when `NODE_ENV === "test"` or Gmail creds are absent in non-production.
- **Sender Identity**: Always `"EMAIL_FROM_NAME <GMAIL_USER>"` with the same `Reply-To`.
- **Daily Quota Guard**: `email_logs` tracks only `purpose` + timestamp over rolling 24h (`480/day` total OTP priority cap; notifications stop at `400/day` and degrade cleanly to in-app notifications).

## 5. Server-Side Sign-In / Sign-Out Route Guards (`src/lib/auth/`)

- `src/middleware.ts` enforces baseline cookie presence + security headers without DB queries.
- Authoritative DB state checks live in `src/lib/auth/route-guard.ts` (`resolveUserHomeRoute`, `getRouteGuardRedirect`) and `src/lib/auth/server-guard.ts` (`enforceRouteAccess`, `makeGuardedLayout`), wired into all auth, student, and admin route layouts.
- **Rule**: A signed-in browser must explicitly **Sign out** (calling `POST /api/auth/logout` and navigating to `/`) before visiting `/login`, `/register`, `/reset-password`, or `/admin/login`. Welcome (`/` via `WelcomeHero`) swaps `"Registration"` / `"Login"` for `"Open dashboard"` + `"Sign out"` while signed in.

## 6. Demo Dataset, Safety Guards & Live Operations (`DEMO_MODE`)

- **Seed / Reset / Verify CLI (`prisma/demo-seed.ts`, `prisma/demo-reset.ts`, `prisma/demo-verify.ts`)**: Run via `npm run demo:reset`, `npm run demo:seed`, `npm run demo:verify`. Protected by `DEMO_MODE="true"`, `DEMO_DATABASE="true"`, and `NODE_ENV !== "production"`. Seeds 50 Indian hostel students, 30 days of realistic meal/guest/refund/complaint/rating/audit history through the real service layer with an injectable `Clock` (`src/lib/time/clock.ts`), and 14 days of future North Karnataka menus.
- **Reserved Email Domains (`src/lib/email/config.ts`)**: `sendEmail()` skips SMTP delivery for `.example.com`, `.example.org`, `.example.net`, `.test`, `.invalid`, and `.example`.
- **Demo Mode UI & Live Operations**: When `DEMO_MODE=true` (non-production), `DemoModeBanner` renders across shells, polling shortens to `5s`, and `/pending` and `/admin` queue refresh live.
- **Truthful Health & DB Metrics**: `AdminShell` displays live DB connectivity from `/api/health` (`Connected` / `DB issue` / `Unreachable`), poll health (`Live · <IST>` / `Reconnecting`), newest-first pending approvals, and DB-driven today cancellation & expiring-within-5-days counts. See `docs/demo-flow.md` and `docs/demo-accounts.md`.

## 7. Live Gate QR Scanner (`/admin/scanner`, `/api/admin/scan`, `scan_events`)

- **Webcam Viewfinder (`src/components/scanner/gate-qr-scanner.tsx`)**: Dynamically imports `@yudiel/react-qr-scanner` (`ssr: false`), self-hosts `public/wasm/zxing_reader.wasm`, uses user-accessible default webcam + camera `<select>` persisted in `localStorage`, scans at `~10/sec` (`retryDelay: 100`), pauses on decode (`2.5s` valid / `4.0s` invalid or `"Scan next"`), ignores identical repeats within `3s`, and releases all media tracks on Stop, unmount, route change, or `>60s` hidden tabs.
- **Security Headers (`src/lib/security/headers.ts`)**: `Permissions-Policy` allows `camera=(self)` strictly on `/admin/scanner` (`camera=()` elsewhere); CSP permits `'wasm-unsafe-eval'` and `'self' blob:` workers with zero CDN hosts.
- **Server Verification & Audit**: `POST /api/admin/scan` (and alias `POST /api/admin/scanner/scan`) enforces admin auth, Zod `2048`-char `v1.` validation, `120/min/admin` rate limit, constant-time HMAC check before step expiry (`EXPIRED_CODE` vs opaque `INVALID`), plan lifecycle (`ACTIVE`/`GRACE`) & IST meal window checks, atomic `ISSUED -> SERVED` `updateMany`, and immutable `scan_events` inserts (SHA-256 `tokenHash`). `/api/admin/scanner/summary` drives `Verified`/`Rejected`/`Pass Rate` and latest-20 `Recent Gate Scans`. Non-prod `DEMO_MODE` adds Demo Time override, `POST /api/admin/scanner/demo-reset`, and local `Scan from image`. See `docs/scanner-guide.md`.

## 8. Real-Time Synchronization (`realtime_events`, SSE + Catch-Up Sync)

- **Server-Side Delivery**: Domain mutations write outbox events inside the same Prisma transaction (`src/services/realtime.service.ts`) and emit post-commit to `GET /api/realtime/stream` (`src/app/api/realtime/stream/route.ts`), keeping deny-all Supabase RLS intact. `GET /api/realtime/sync?since=<seq>` handles offline/reconnect catch-up.
- **Authorization & Privacy**: Admins subscribe only to `admin`; pending/rejected/suspended students subscribe only to `student:${userId}`; approved students also subscribe to `broadcast:students`. `sanitizeRealtimePayload()` strips secrets and encrypted/raw PII recursively.
- **Client UI (`src/components/realtime/`)**: One shared `RealtimeProvider` per portal (`StudentShell` / `AdminShell`) drives 5-state `ConnectionStatusPill` indicators, live notification bells with IST timestamps, live refund badge updates, complaint resolution updates, meal/menu updates, QR served badges, and clean logout teardown. See `docs/realtime-architecture.md`.
