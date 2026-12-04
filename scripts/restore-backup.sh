#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -lt 2 ]; then
  echo "Usage: $0 <encrypted-backup.tar.gz.enc> <target-direct-postgres-url>"
  exit 1
fi

ENCRYPTED_FILE="$1"
TARGET_DIRECT_URL="$2"

if [ -z "${BACKUP_ENCRYPTION_PASSPHRASE:-}" ]; then
  echo "Error: BACKUP_ENCRYPTION_PASSPHRASE environment variable must be set."
  exit 1
fi

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

echo "Decrypting backup archive..."
openssl enc -d -aes-256-cbc -pbkdf2 -in "$ENCRYPTED_FILE" -out "$WORK_DIR/backup.tar.gz" -pass env:BACKUP_ENCRYPTION_PASSPHRASE

echo "Extracting archive..."
tar -xzf "$WORK_DIR/backup.tar.gz" -C "$WORK_DIR"

echo "Restoring PostgreSQL dump into target database..."
pg_restore --clean --if-exists --no-owner --no-acl -d "$TARGET_DIRECT_URL" "$WORK_DIR/backup_bundle/database.dump"

echo "Database restore completed. Restored photo files are available in $WORK_DIR/backup_bundle/photos if manual re-upload is needed."
