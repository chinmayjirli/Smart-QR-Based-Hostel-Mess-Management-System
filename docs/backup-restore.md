# Encrypted Backup & Restore Test Instructions (`docs/backup-restore.md`)

## Automated Daily Backups

- Workflow: `.github/workflows/backup.yml` runs daily at **20:30 UTC (02:00 AM IST)**.
- Exports the production PostgreSQL database (`pg_dump -F c`) and all private student photos from Supabase Storage (`student-photos`), archives them, and encrypts with **AES-256-CBC (PBKDF2)** using `BACKUP_ENCRYPTION_PASSPHRASE`.
- Stored privately as GitHub Actions Artifacts with a **14-day retention window** (within the 7–14 day requirement).

## Required GitHub Repository Secrets

- `PROD_DIRECT_URL` (Supabase prod direct connection URL on port 5432)
- `PROD_SUPABASE_URL`
- `PROD_SUPABASE_SERVICE_ROLE_KEY`
- `PROD_SUPABASE_BUCKET` (`student-photos`)
- `BACKUP_ENCRYPTION_PASSPHRASE` (strong random passphrase stored only in GitHub Secrets + password manager)

## Restore Drill (Test Monthly on a Disposable Dev Database)

1. Download the latest `mess-encrypted-backup-<run_id>` artifact from GitHub Actions and unzip it.
2. Create or reset a **disposable** Supabase dev/test project (never run a restore drill against production).
3. Run:
   ```bash
   export BACKUP_ENCRYPTION_PASSPHRASE="your-secret-passphrase"
   bash scripts/restore-backup.sh backup-YYYYMMDD-HHMMSS.tar.gz.enc "$DEV_DIRECT_URL"
   ```
4. Verify restored row counts (`users`, `student_profiles`, `subscriptions`, `qr_passes`, `audit_log`) and confirm `/api/health` returns `ok: true`.
