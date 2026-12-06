# Limitations and Future Work (`docs/limitations-and-future-work.md`)

## Current Scope & Deliberate Limitations

1. **Single-Mess, English-Only Scope**
   The schema and UI model one hostel mess and English copy only (no multi-campus/multi-mess tenant partitioning or multi-language i18n bundles).
2. **Offline Payment Verification**
   Registration and renewal fees (UPI/cash) are verified offline by an admin against college receipts; online payment gateway webhooks (Razorpay/Stripe) are intentionally excluded to stay 100% free-tier without commercial KYC.
3. **Free-Tier Quotas**
   - **Gmail SMTP Personal Limit (~500 emails/day)**: Suitable for daily OTP logins and incremental notifications (~15–100 students), whereas mass onboarding of 1,000+ students on Day 1 requires staggered batches or adding a dedicated transactional API provider (e.g., Resend/Amazon SES).
   - **Gemini Free Tier**: Rate-limited; mitigated via normalized `recipes_cache` persistence and automatic manual-entry fallback.
   - **Supabase Free Tier (500 MB DB)**: Sufficient for full college demo + normal mess terms; long-term 2,000-student production requires periodic 90-day archival roll-up of raw `qr_passes` and `cancellations` (`docs/scaling-notes.md`).
4. **No Background Queue Workers**
   Vercel Hobby limits cron frequency (`vercel.json` has only a daily keep-alive ping), so time-driven state transitions run cleanly at read time (`lifecycle.service.ts` and `qr.service.ts`) rather than via push cron alerts.
5. **Local Dev Storage Fallback**
   When Supabase keys are absent in local dev/CI, photos fall back safely to an off-repo `.local-storage/` folder; live signed-URL testing requires a configured Supabase private bucket (`student-photos`).

## Planned Future Enhancements

1. **Automated Online UPI/Payment Reconciliation**: Integrate college ERP / Razorpay UPI QR webhooks for instant auto-approval upon fee settlement.
2. **Offline IndexedDB Scanner Queue**: Cache the evening eligible student roster inside a Service Worker / IndexedDB so counter staff can scan `MESS-XXXX` passes even during Wi-Fi dropouts and sync when reconnected.
3. **Secondary Email Provider Failover**: Pluggable email provider interface (`src/lib/email/index.ts`) extended to automatically fail over to Resend/Amazon SES if daily Gmail quota approaches 480/day.
4. **Biometric / RFID Hostel ID Tap Integration**: Support WebUSB/NFC college ID card readers alongside rotating QR passes on `/admin/scanner`.
5. **Automated Monthly Roll-Up Job & Push Notifications**: Periodic summary materialization for multi-year analytics and optional Web Push (`VAPID`) meal reminders before daily cut-off.
