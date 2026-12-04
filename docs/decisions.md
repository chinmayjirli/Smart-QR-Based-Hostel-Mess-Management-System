# Architecture & Business Decisions (`docs/decisions.md`)

This document records assumed defaults and engineering decisions for the Hostel/College Mess Management Web App.

## Confirmed / Assumed Defaults

| Area                    | Decision / Default                                                                    | Notes                                                                                                                                                   |
| ----------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Trusted Device Duration | 30 days                                                                               | Students can mark a browser as trusted via HttpOnly signed cookie; expires after 30 days. Admins require OTP on every login (no trusted-device bypass). |
| Early Renewal Extension | Extends from current `endDate` while active/grace; otherwise from today (IST)         | Prevents students from losing remaining days when renewing early.                                                                                       |
| Guest Meal Defaults     | Max 3 guests per host per meal; pre-booked guest cut-off is 2 hours before meal start | Both values stored in `meal_settings` and editable by admins.                                                                                           |
| "3 Months" Report Range | Last 90 days (IST)                                                                    | Consistent calendar window for reports and roll-up planning.                                                                                            |
| Timezone                | All business logic in IST (`Asia/Kolkata`, UTC+05:30)                                 | No cron dependency for business state; expiry/grace/no-show derived on read.                                                                            |
| Money Representation    | Integer paise (`Int` in PostgreSQL)                                                   | Avoids IEEE-754 floating-point drift; input parsed string-safely.                                                                                       |
| Plan Grace Days         | Default 5 days per plan (admin-editable)                                              | Monthly plan duration fixed at 30 days from start date; semester/year durations editable by admin.                                                      |

## Phase 1 Technical Decisions

1. **Password Hashing**: `bcryptjs` (cost factor 12) is used for cross-platform compatibility across Windows development and Vercel serverless Linux runtimes without native binary issues.
2. **Phone Encryption at Rest**: AES-256-GCM authenticated encryption (`PHONE_ENCRYPTION_KEY`) stored as `iv:authTag:ciphertext` in `student_profiles.phone_encrypted`. Phone numbers are never indexed or searchable.
3. **USN Release on Rejection ("Reject and Release USN")**: `student_profiles.usn` is a unique nullable column. When an admin performs "Reject and release USN", `usn` is set to `NULL` while `released_usn` preserves the historical USN for audit/display, allowing a new registration with that USN.
4. **MESS ID Sequence**: Generated atomically via a PostgreSQL sequence (`mess_id_seq`) formatted as `MESS-0001` on first approval and never reused even if a student is rejected, voided, or suspended.
5. **Concurrent Admin Approvals**: Enforced inside a Prisma `$transaction` using conditional `updateMany` (`where: { id, approvalStatus: "PENDING" }`). If `count === 0`, the second admin receives HTTP 409 Conflict ("first action wins").
6. **Audit Log Immutability**: Enforced both in application layer (no update/delete repository methods) and at the PostgreSQL database level via a `BEFORE UPDATE OR DELETE` trigger on `audit_log` that raises an exception.
7. **Supabase Row-Level Security (RLS)**: Enabled on every table with deny-all default policies for `anon` and `authenticated` Supabase roles; all database access happens strictly server-side through Prisma.
8. **Session TTLs**: Student session = 12 hours; Admin session = 2 hours (extended during an open meal window when using the scanner). Sensitive admin actions require password re-entry within the last 10 minutes (or inline verification).
9. **Photo Processing & Storage**: Uploaded photos are validated by magic-byte/image decoding via `sharp`, EXIF/GPS metadata is stripped, and two WebP variants are stored in a private Supabase Storage bucket (compressed full ~150 KB, thumbnail ~20 KB) served exclusively via short-lived signed URLs. In local dev/test without Supabase credentials, a `.local-storage/` fallback stores files safely off-repo.
10. **Subscription End Date Calculation**: `endDate` is an inclusive IST calendar date (`addIstDays(startDate, durationDays - 1)`), so a 30-day monthly plan starting `2026-12-01` covers 30 full days (`2026-12-01` through `2026-12-30` inclusive).
11. **Rotating QR Step & Anti-Screenshot Tolerance**: QR tokens rotate every **30 seconds** (`step = Math.floor(serverMs / 30000)`). The scanner accepts the current step, the immediately preceding step ONLY within the first **5 seconds** after a 30s boundary (to handle camera scan latency), and the next step ONLY within the last **3 seconds** before a boundary. Any screenshot older than 5 seconds after rotation is rejected.
12. **AI Ingredient Helper Scaling & Sanity Bounds**: Gemini returns structured JSON for **1 single serving** only (`quantityPerServing` capped `<= 2000`, max 40 ingredients, allowed units `g|kg|ml|l|pcs|tsp|tbsp`). Deterministic server code multiplies by `studentCount` (`1..5000`). All outputs are labeled `"Approximate estimate only — verify quantities manually before procurement."`
13. **Backup Retention & Keep-Alive Cron**: Daily encrypted GitHub Actions backups use a **14-day artifact retention** (within 7–14 days). Vercel cron is used strictly for a single daily `/api/cron/keep-alive` database ping (`0 2 * * *`).
