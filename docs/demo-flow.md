# MessMate — Live Demo Guide & Walkthrough

This checklist prepares and runs a live 50-student demonstration with real-time admin registration alerts, automatic pending-to-dashboard promotion, rotating QR verification, and 30-day database-backed analytics.

---

## 1. Pre-Demo Environment Checklist

Verify these items in `.env.local` (never commit `.env.local`):

- [ ] `DATABASE_URL` and `DIRECT_URL` point to your **demo** PostgreSQL database (never production).
- [ ] `DEMO_MODE="true"` (enables `DEMO MODE` banner, `5s` admin/pending live polling, relaxed cut-off/next-day timing rules for walkthroughs, and non-production `Demo OTP Helper` card).
- [ ] `DEMO_DATABASE="true"` (safety flag required by `npm run demo:reset` and `npm run demo:seed`; never set in production).
- [ ] `NODE_ENV="development"` (or non-production staging — `demo:seed` / `demo:reset` and the Demo OTP Helper refuse to run when `NODE_ENV="production"`).
- [ ] Email check (if sending live OTPs via Gmail instead of `EMAIL_DRIVER="console"`):
  ```bash
  npm run email:test -- your-test-recipient@gmail.com
  ```
- [ ] Cloudflare Turnstile keys (`NEXT_PUBLIC_TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY`) configured, or omitted in local dev for silent local verification.
- [ ] Camera permission tested in browser if demonstrating webcam QR scanning on `/admin/scanner` (manual paste / `Verify Token` works too).
- [ ] Two separate browser profiles/windows ready:
  - **Window A (Laptop, Normal Profile):** Admin signed in on `/admin`
  - **Window B (Incognito / Second Profile or Mobile Viewport):** Student registration & dashboard flow

---

## 2. Reset, Seed & Verify Demo Dataset

Run these commands cleanly before starting `npm run dev`:

```bash
npx prisma migrate deploy
npm run demo:reset
npm run demo:seed
npm run demo:verify
```

Expected verification:

- `demo:seed` prints `studentsSeeded: 50`, generates `demo-assets/sample-student-{1..3}.png`, and writes gitignored `demo-credentials.local.md` (with admin & sample student demo logins).
- `demo:verify` runs 15 database invariant checks (exact state breakdown `3` pending / `2` rejected / `2` suspended / `43` approved; `MESS-0001`..`MESS-0045` continuous; `24h+` pending alert; zero reserved-domain email deliveries; 30-day meal counts/guests/complaints/ratings/refunds; 14-day future menus) and exits `0`.

Start the app:

```bash
npm run dev
```

---

## 3. Step-by-Step Live Walkthrough Script

### Step A — Admin Sign-In (Window A)

1. Open `/admin/login`. Click **Fill Demo Admin** (or enter credentials from `demo-credentials.local.md`) and submit **Send Login OTP**.
2. Read the 6-digit OTP from the inbox (or terminal log / `Demo OTP Helper` once signed in) and sign in to `/admin`.
3. Point out:
   - Subtle amber `DEMO MODE` bar at the top confirming 5s polling & relaxed timing locks.
   - Sidebar **API & DB Health** pill (`Connected`, server IST timestamp) and header **Live** status pill with server IST time.
   - **Pending Approvals (`3`)** in the header & sidebar, including the `> 24h` waiting highlight on the oldest seeded registration (`Raghavendra Rao` / first old submission).
   - **Today's Prep Snapshot** (Breakfast, Lunch, Dinner) computed from live DB cancellations & guest bookings, plus **Subscriptions Expiring <= 5 Days** and **Demo OTP Helper (Latest 5)**.

### Step B — Live Student Registration (Window B -> Window A Real Time)

1. In Window B, open `/`, click **Registration** -> `/register`.
2. Fill valid student details (e.g., USN `2BA25CS901`, valid student photo from `demo-assets/sample-student-1.png` or webcam upload). Note:
   - Domain typo check suggests `"Did you mean gmail.com?"` if mistyped.
   - Eye icon toggles password visibility cleanly without submitting.
   - No re-enter email or upfront meal plan field.
3. Submit **Register & Send Email OTP**:
   - **Immediately in Window A (`/admin`)**, within `<= 5 seconds`, observe the toast (`New registration: <Name>`), unread bell badge increment, Pending Approvals counter (`3 -> 4`), the new student at the **top** of the pending queue, and the registration OTP inside **Demo OTP Helper (Latest 5)**.
4. Enter the 6-digit OTP in Window B (demonstrating **Change email** if asked) -> automatically signs in and lands on `/pending` (**Waiting for admin approval**).

### Step C — Admin Approval -> Automatic Student Dashboard

1. In Window A (`/admin`), click **Approve** on the newly registered student, confirm the meal plan (`MONTHLY` default), fee paid, payment mode (`UPI`/`CASH`), and click **Confirm Approval**.
2. Show the toast assigning `MESS-0046`.
3. Switch focus to Window B (`/pending`) **without touching refresh**: within `<= 5 seconds`, `/pending` automatically displays `MESS-0046` and navigates straight to `/dashboard`.

### Step D — Student Daily Actions & QR Pass (Window B)

1. On `/dashboard` & `/meals`, show weekly North Karnataka veg menu dishes and cancel/un-cancel an upcoming meal (in `DEMO_MODE=true`, cut-off & next-day locks are relaxed). Show refundable balance update cleanly.
2. Open `/qr` to show the rotating `30s` meal pass QR pass + countdown ring.

### Step E — Dining Gate Verification & Admin Pages (Window A)

1. Open `/admin/scanner`, scan or paste the student's `v1.` QR token: first verify shows `VALID`, second scan immediately returns `ALREADY_SERVED` (atomic anti-replay).
2. Walk quickly through seeded sidebar pages:
   - **Students (`/admin/students`):** 50+ paginated cards (15/page), search by name/USN/`MESS-XXXX`, status filters, void/edit/suspend/email-recovery modals.
   - **Meal Management (`/admin/counts`):** Breakfast/Lunch/Dinner locked & live prep snapshots + guest bookings + offline CSV export.
   - **Reports & Analytics (`/admin/reports`):** 30-day attendance trend, meal breakdown, ratings summary, and CSV/Excel/PDF exports.
   - **Menu, Refunds, Complaints, Settings, Admins, Activity Logs (`audit_log`):** all populated with 30-day seeded history and immutable audit records.
