# 10-Minute Live Demo Script (`docs/demo-script.md`)

This script guides a smooth 10-minute presentation for your project guide using the seeded 15-student, 30-day dataset.

## Before You Start (5 Minutes Prior)

1. Ensure `.env.local` points to your `dev` database and has **`DEMO_MODE="true"`** (allows generating QR codes immediately without waiting for meal cut-off).
2. Reset and re-seed fresh demo data:
   ```bash
   npm run db:demo-reset
   ```
3. Start the app locally (`npm run dev` on `http://localhost:3000`) or open your Staging/Preview URL.
4. Open **two separate browser windows** side by side (e.g., Chrome normal profile for **Student**, Chrome Incognito/Edge for **Admin**) so session cookies never collide.

### Demo Accounts Cheat-Sheet (`prisma/demo-seed.ts`)

| Role                        | Email                 | Password                 | State in Demo Seed                                |
| :-------------------------- | :-------------------- | :----------------------- | :------------------------------------------------ |
| **Admin**                   | `admin@example.edu`   | `ChangeMeStrongPass123!` | Active Admin (OTP required on every login)        |
| **Student (Approved)**      | `1ms23cs001@demo.edu` | `DemoStudent123!`        | `MESS-0001`, Active 30-day plan                   |
| **Student (Expiring Soon)** | `1ms23cs010@demo.edu` | `DemoStudent123!`        | Active plan expiring in ~3 days                   |
| **Student (Grace)**         | `1ms23cs009@demo.edu` | `DemoStudent123!`        | In 5-day grace period after endDate               |
| **Student (Pending >24h)**  | `1ms23cs012@demo.edu` | `DemoStudent123!`        | Pending 36 hours (highlighted amber on dashboard) |
| **Student (Suspended)**     | `1ms23cs015@demo.edu` | `DemoStudent123!`        | Suspended (scanner returns `SUSPENDED`)           |

---

## Minute-by-Minute Walkthrough

### 0:00 – 1:30 | Public Menu & New Student Registration + OTP

1. **(Home `/` on Student Window)**: Show today's published pure-veg menu without logging in (mobile-responsive layout, PWA installable banner).
2. Click **Register** (`/register`):
   - Fill Name (`"Kavya Sharma"`), USN (`"1MS23CS099"`), Room (`"B-105"`), Phone (`"9876543210"`), Email (`"kavya@college.edu"`), and Password (with show/hide toggle), upload any clear photo, and accept consent.
   - Click **Register & Send Email OTP** -> step 2 displays `"kavya@college.edu"` with a **Change email** link back to step 1 if typed incorrectly.
3. Read the 6-digit OTP from the Gmail inbox (or console/capture log in local dev), submit OTP -> app automatically signs the student in and opens **`/pending`** showing **"Waiting for admin approval"**, `"Account Under Review"`, photo thumbnail, and auto-polling status check.

---

### 1:30 – 3:00 | Admin Login (Always OTP) & Student Approval

1. **(Admin Window)**: Navigate directly to the hidden staff URL `/admin/login` (or sign in via `/login` — role-based routing automatically sends admins to `/admin` after mandatory OTP). Sign in with `admin@example.edu` / `ChangeMeStrongPass123!`.
   - Point out to the guide: **Admins require an email OTP on every login** (no "Remember this device" bypass). Enter the OTP.
2. **(Admin Dashboard `/admin`)**:
   - Point out the top-bar **Notifications** bell badge, `"New registration"` item in the bell dropdown, and **Pending Approvals** queue (plus `1ms23cs012@demo.edu` highlighted as `>24 hours`), **Today's Meal Counts**, and **Plans Expiring Soon** (`1ms23cs010@demo.edu`).
3. On `/admin` or **Students (`/admin/students`)** -> **Pending Queue**:
   - Click **Approve** on `"Kavya Sharma"`, confirm the plan (default `MONTHLY` from Settings, `₹3000.00`), payment mode (`UPI`), and reference note.
   - Mention: Concurrent clicks by two admins use a PostgreSQL conditional transaction so the first wins and the second gets HTTP `409 Conflict`.
4. **(Student Window — No Manual Reload)**: Within a few seconds on `/pending`, the student automatically sees **"You are approved! Your MESS ID is MESS-XXXX"** and transitions straight to **`/dashboard`** with active 30-day plan dates in IST.

---

### 3:00 – 4:30 | Menu, Meal Cancellation & Un-Cancel (Refund Math)

1. Log in as `1ms23cs001@demo.edu` / `DemoStudent123!` in the Student window (or continue with approved `"Kavya Sharma"`).
2. Open **Meals (`/meals`)**:
   - Show the 7-day veg menu (weekly template + special daily override).
   - Click **Cancel** on tomorrow's Breakfast -> Refund credit (`₹40.00`) updates immediately (computed in integer paise, never floating point, capped at total fee paid).
   - Click **Un-cancel** -> Cancellation reverses and refund credit returns to previous balance cleanly.

---

### 4:30 – 7:00 | Rotating QR Pass (`DEMO_MODE=true`), Live Scan, Duplicate & Screenshot Replay

1. **(Student Window)**: Open **My QR (`/qr`)**.
   - Show the live **30-second countdown** rotating QR pass (`v1.<code >.<step>.<hmac>`) synced to server time so offline/clock skew does not break scanning.
2. **(Admin Window)**: Open **Scanner (`/admin/scanner`)**.
   - Scan the QR via camera (or copy the live token shown / test camera over HTTPS) -> Verdict: **`VALID`** with student's **name, room, `MESS-XXXX` ID, and photo thumbnail** for visual counter verification.
3. **Scan the exact same QR again**:
   - Verdict immediately returns **`ALREADY_SERVED`** with the exact IST timestamp (`atomic database update prevents double-serving`).
4. **Screenshot Replay Check**:
   - Wait >35 seconds after a 30s boundary using a captured older token and scan -> Verdict: **`INVALID — Expired QR code (possible screenshot)`**.
5. **Manual Serve Fallback**:
   - Enter `MESS-0001` in **Manual Lookup / Serve**, choose a meal, supply mandatory reason (`"Phone battery dead"`), and mark served (recorded in `audit_log`).

---

### 7:00 – 8:30 | Analytics Reports, Bar Charts, Text Insights & Exports

1. **(Admin Window)**: Open **Reports (`/admin/reports`)**.
   - Toggle ranges (`1 Day`, `3 Months (90d)`, `6 Months`, `12 Months`) -> note **`"Data available: 30 days"`** stays accurate and charts never break on empty/small data.
   - Switch views: `Day-wise`, `Meal-wise`, and `Student-wise` (showing Booked, Served, Cancelled, No-Show, Refund Credit, Guests).
   - Point out **Recharts bar charts** + **deterministic auto-generated text insights** (no AI hallucinations, computed strictly from integer totals).
   - Click **Export CSV**, **Export Excel (.xlsx)**, and **Export PDF** -> all three download cleanly without headless Chromium.

---

### 8:30 – 10:00 | AI Ingredient Helper & Insert-Only Audit Log

1. Open **AI Helper (`/admin/ai-helper`)**:
   - Enter dish `"Paneer Butter Masala"` and Student Count `450`.
   - Point out: Gemini generates **1 single serving** JSON -> deterministic server code multiplies by `450`, labels everything `"Approximate estimate only"`, caches by normalized dish name, lets admin edit & persist per-serving values, and falls back to manual entry if quota runs out.
2. Open **Audit Log (`/admin/audit-log`)**:
   - Show recorded actions (`STUDENT_APPROVED`, `SCANNER_MANUAL_SERVE`, etc.) and explain PostgreSQL's `BEFORE UPDATE OR DELETE` trigger makes the audit log append-only even against direct SQL mutations.
