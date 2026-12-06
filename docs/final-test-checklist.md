# Final Pre-Demo & Production Test Checklist (`docs/final-test-checklist.md`)

## Automated Checks

- [ ] `npm run lint` passes with 0 errors and 0 warnings
- [ ] `npm run format:check` passes
- [ ] `npm run typecheck` passes under TypeScript `strict`
- [ ] `npm test` passes all unit & component tests
- [ ] `npm run test:integration` passes all real-PostgreSQL concurrency, constraint, and trigger tests
- [ ] `npm run build` succeeds cleanly with `DEMO_MODE="false"`
- [ ] `npm run test:e2e:full` passes full Playwright end-to-end journeys on mobile and desktop viewports
- [ ] `npm run test:load` completes 15-student concurrent load test with 0 unexpected 5xx errors

## Manual & Live-Environment Checks

- [ ] **Real Smartphone HTTPS Camera Scan**: Open `/admin/scanner` on an actual mobile phone over HTTPS (`https://<your-app>.vercel.app`), grant camera permission, scan a student's live `/qr` screen -> confirm `VALID` verdict with photo & `MESS-XXXX` ID, then scan again -> confirm `ALREADY_SERVED`.
- [ ] **Anti-Screenshot Rejection**: Screenshot the student's `/qr` screen, wait > 35 seconds (past the 30s rotation + 5s grace), scan the screenshot -> confirm `INVALID` ("Expired QR code").
- [ ] **Live Gmail SMTP OTP & Turnstile**: Register a real test email on Vercel Preview/Prod, confirm Cloudflare Turnstile passes and 6-digit verification OTP arrives in inbox.
- [ ] **Offline / Downtime Fallback**: Open `/menu-offline` once online, toggle browser DevTools to Offline, reload `/menu-offline` -> cached 7-day menu renders cleanly. Download `/api/admin/counts/evening-list` CSV.
- [ ] **Backup Restore Drill**: Run `.github/workflows/backup.yml` manually once and test `scripts/restore-backup.sh` on a disposable dev Supabase project.
