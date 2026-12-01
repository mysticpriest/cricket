#!/usr/bin/env bash
# Run in a disposable Linux runner. All real database output is encrypted before upload.
set -euo pipefail
umask 077
: "${BACKUP_DATABASE_URL:?Set BACKUP_DATABASE_URL in GitHub Actions secrets}"
: "${BACKUP_PASSPHRASE:?Set a unique, random BACKUP_PASSPHRASE of at least 32 characters}"
if [[ ${#BACKUP_PASSPHRASE} -lt 32 ]]; then echo 'Backup passphrase must be at least 32 characters' >&2; exit 1; fi
# Require direct TLS to Neon for live dumps. Local plaintext is accepted only for CI fixtures.
if [[ "${BACKUP_TEST_MODE:-0}" != 1 ]]; then
 node -e 'const u=new URL(process.env.BACKUP_DATABASE_URL);if(!["postgres:","postgresql:"].includes(u.protocol)||!u.hostname.endsWith(".neon.tech")||u.hostname.includes("-pooler.")||!["require","verify-ca","verify-full"].includes(u.searchParams.get("sslmode")))process.exit(1)' || { echo 'Use a direct Neon TLS connection' >&2; exit 1; }
fi
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "${BACKUP_OUTPUT_DIR:-backup-output}"
out="${BACKUP_OUTPUT_DIR:-backup-output}/cricket-$(date -u +%Y%m%dT%H%M%SZ).dump.gpg"
# Pin client major version to Neon PostgreSQL 18. Pass the URI inside the isolated
# disposable container; never interpolate it into a workflow command or print it.
export BACKUP_DATABASE_URL
if [[ "${BACKUP_TEST_MODE:-0}" != 1 ]]; then
 BACKUP_DATABASE_URL="$(node -e 'const u=new URL(process.env.BACKUP_DATABASE_URL);u.searchParams.set("sslmode","verify-full");u.searchParams.set("sslrootcert","system");u.searchParams.delete("channel_binding");console.log(u.toString())')"
fi
docker run --rm --network host -e BACKUP_DATABASE_URL postgres:18 sh -c 'exec pg_dump --dbname="$BACKUP_DATABASE_URL" --format=custom --schema=public --no-owner --no-acl' > "$tmp/db.dump" 2>"$tmp/dump.log" || {
 if [[ "${BACKUP_TEST_MODE:-0}" == 1 ]]; then cat "$tmp/dump.log" >&2; fi
 echo 'pg_dump failed (check backup role and connection settings privately)' >&2; exit 1;
}
# Validate archive before encrypting; no object names or raw records in job logs.
docker run --rm -i postgres:18 pg_restore --list < "$tmp/db.dump" > "$tmp/toc" 2>/dev/null
grep -q 'TABLE DATA' "$tmp/toc" || { echo 'Backup is missing table data entries' >&2; exit 1; }
printf '%s' "$BACKUP_PASSPHRASE" > "$tmp/passphrase"
gpg --batch --yes --pinentry-mode loopback --passphrase-file "$tmp/passphrase" --symmetric --cipher-algo AES256 --s2k-mode 3 --s2k-digest-algo SHA512 --s2k-count 65011712 --compress-algo none --output "$tmp/encrypted" "$tmp/db.dump"
# Test decryption without exposing the archive; both hashes must match.
gpg --batch --yes --pinentry-mode loopback --passphrase-file "$tmp/passphrase" --decrypt "$tmp/encrypted" > "$tmp/check" 2>/dev/null
cmp -s "$tmp/db.dump" "$tmp/check"
# Keep usage well below the free storage allowance. Refuse larger files instead of billing silently.
size="$(wc -c < "$tmp/encrypted")"
if (( size > 20 * 1024 * 1024 )); then echo 'Encrypted backup exceeds 20 MiB safety cap; download a manual export and review storage limits' >&2; exit 1; fi
mv "$tmp/encrypted" "$out"
printf 'Encrypted backup validated (%s bytes). No raw database files retained.\n' "$size"
