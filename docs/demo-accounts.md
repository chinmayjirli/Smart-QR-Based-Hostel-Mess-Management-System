# MessMate — Demo Dataset & Account Overview

> **Security note:** No plaintext passwords are stored in version control. After running `npm run demo:seed`, inspect the gitignored local file `demo-credentials.local.md` in the repository root for exact demo login emails and passwords.

---

## 1. Admin & Staff Accounts

| Role              | Email Source                                      | Auth Flow            | Notes                                                      |
| ----------------- | ------------------------------------------------- | -------------------- | ---------------------------------------------------------- |
| Primary Admin     | `ADMIN_SEED_EMAIL` (default `admin@example.edu`)  | Password + Email OTP | Active administrator seeded via `seed.ts` / `demo-seed.ts` |
| Co-Warden (Admin) | `warden.desk@staff.example.com` (reserved domain) | Password + Email OTP | Secondary active admin for audit-log variety               |

Admins always verify password + 6-digit email OTP (or inspect the non-production **Demo OTP Helper** on `/admin`).

---

## 2. Seeded Student Cohort (`50` Students Total)

All 50 seeded students use reserved RFC 2606 addresses (`firstname.lastname@students.example.com`) so `src/lib/email/` skips SMTP delivery cleanly (`[EMAIL] skipped (reserved domain)`) and avoids burning Gmail's 500/day quota.

| State Breakdown        | Count | Identifiers / Details                                                                          |
| ---------------------- | ----- | ---------------------------------------------------------------------------------------------- |
| **Approved (Active)**  | `34`  | Includes `6` students expiring within `<= 5` days (shown in **Expiring Soon** on `/admin`)     |
| **Approved (Grace)**   | `5`   | Subscription ended 1–4 days ago (within 5-day grace period)                                    |
| **Approved (Expired)** | `4`   | Ended more than 5 days ago (past grace period)                                                 |
| **Suspended**          | `2`   | Retain historical `MESS-0001` & `MESS-0002` + reasons; QR gate rejects as `SUSPENDED`          |
| **Pending**            | `3`   | `1` submitted `> 36h` ago (triggers amber `> 24h` badge on `/admin`), `2` submitted recently   |
| **Rejected**           | `2`   | Rejected with realistic reasons (`"Payment not received"`, `"Photo unclear, please re-apply"`) |

- **Plan Mix across 45 historically approved students (`MESS-0001`..`MESS-0045`):** `22` Monthly (`₹3,000`), `18` Semester (`₹14,000`), `5` Year (`₹26,000`), mixed `UPI` and `CASH` with realistic payment reference notes.
- **USNs:** Valid engineering USNs across branches `CS`, `EC`, `ME`, `CV`, `EE`, `IS`, `AI` (`2BA22..25...001`–`050`).
- **Sample Live Registration USNs:** Use `2BA25CS901` (or any unused `2BA25..` USN) with a personal test Gmail/console email and a sample photo from gitignored `demo-assets/sample-student-{1..3}.png`.
- **Re-apply Demo Accounts:** Use one of the 2 `REJECTED` students listed in `demo-credentials.local.md` to demonstrate `/pending` rejection reason + **"Re-apply"** flow.
