#!/usr/bin/env bash
# Run in a disposable Linux runner. All real database output is encrypted before upload.
set -euo pipefail
umask 077
: "${BACKUP_DATABASE_URL:?Set BACKUP_DATABASE_URL in GitHub Actions secrets}"
: "${BACKUP_PASSPHRASE:?Set a unique, random BACKUP_PASSPHRASE of at least 32 characters}"
if [[ ${#BACKUP_PASSPHRASE} -lt 32 ]]; then echo 'Backup passphrase must be at least 32 characters' >&2; exit 1; fi
# Require direct TLS to Neon for live dumps. Local plaintext is accepted only for CI fixtures.
if [[ "${BACKUP_TEST_MODE:-0}" != 1 ]]; then
 # An old recovery project's secret must never silently create a valid but stale backup.
 : "${BACKUP_EXPECTED_HOST:?Set the BACKUP_EXPECTED_HOST repository variable to the current direct Neon hostname}"
 node -e 'const u=new URL(process.env.BACKUP_DATABASE_URL);if(u.hostname!==process.env.BACKUP_EXPECTED_HOST)process.exit(1)' || { echo 'Backup target mismatch: verify the current Cricket production endpoint.' >&2; exit 1; }
 node -e 'const u=new URL(process.env.BACKUP_DATABASE_URL);if(!["postgres:","postgresql:"].includes(u.protocol)||!u.hostname.endsWith(".neon.tech")||u.hostname.includes("-pooler.")||!["require","verify-ca","verify-full"].includes(u.searchParams.get("sslmode")))process.exit(1)' || { echo 'Use a direct Neon TLS connection' >&2; exit 1; }
fi
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "${BACKUP_OUTPUT_DIR:-backup-output}"
out="${BACKUP_OUTPUT_DIR:-backup-output}/cricket-$(date -u +%Y%m%dT%H%M%SZ).dump.gpg"
# Never output connection strings or raw production error messages. Print only a
# known diagnostic category; fixture errors can be shown because they are synthetic.
diagnose() {
  local log="$1"
  if [[ "${BACKUP_TEST_MODE:-0}" == 1 ]]; then cat "$log" >&2; fi
  if grep -Eqi '53000|quota.{0,40}(exceed|exhaust|limit)|exceeded.{0,40}(quota|allowance|limit)|compute.{0,40}suspend' "$log"; then
    echo 'Backup blocked by provider quota or suspended compute: check Neon Free plan usage; do not change billing automatically.' >&2
  elif grep -Eqi 'password authentication failed|no password supplied|authentication failed|SASL authentication' "$log"; then
    echo 'Backup authentication failed: verify the password in BACKUP_DATABASE_URL.' >&2
  elif grep -Eqi 'certificate|sslrootcert|SSL error|TLS error|SSL connection|channel binding' "$log"; then
    echo 'Backup TLS verification failed: check the certificate trust store and Neon connection settings.' >&2
  elif grep -Eqi 'permission denied|must be owner|row.level security|insufficient privilege' "$log"; then
    echo 'Backup database permission check failed: review SELECT privileges for the backup role.' >&2
  elif grep -Eqi 'could not translate host|name or service not known|timeout|timed out|connection refused|network is unreachable|failed to connect|could not connect|connection reset|server closed' "$log"; then
    echo 'Backup network connection failed: check the direct Neon endpoint and retry.' >&2
  elif grep -Eqi 'does not exist|invalid connection|invalid URI|invalid percent|invalid value' "$log"; then
    echo 'Backup connection configuration invalid: verify the database, role and URL in Neon.' >&2
  elif grep -Eqi 'version mismatch|server version' "$log"; then
    echo 'Backup client/server PostgreSQL version mismatch.' >&2
  else
    echo 'Backup failed for an unclassified reason; production diagnostics remain redacted.' >&2
  fi
}
export BACKUP_DATABASE_URL
docker_opts=(--rm --network host -e BACKUP_DATABASE_URL)
if [[ "${BACKUP_TEST_MODE:-0}" != 1 ]]; then
  # Check the intended role and database without printing the URL. Use the runner's
  # maintained public CA bundle, not the container image's optional system trust.
  if ! node -e 'const u=new URL(process.env.BACKUP_DATABASE_URL);if(decodeURIComponent(u.username)!=="cricket_backup_reader"||u.pathname!=="/neondb"||!u.password)process.exit(1)'; then
    echo 'BACKUP_DATABASE_URL must be the direct Neon URI for cricket_backup_reader and neondb, including its password.' >&2; exit 1
  fi
  test -s /etc/ssl/certs/ca-certificates.crt || { echo 'Runner CA bundle unavailable' >&2; exit 1; }
  BACKUP_DATABASE_URL="$(node -e 'const u=new URL(process.env.BACKUP_DATABASE_URL);u.searchParams.set("sslmode","verify-full");u.searchParams.set("sslrootcert","/cricket-ca.pem");u.searchParams.delete("sslcert");u.searchParams.delete("sslkey");u.searchParams.delete("channel_binding");u.searchParams.set("connect_timeout","25");console.log(u.toString())')"
  docker_opts+=(-v /etc/ssl/certs/ca-certificates.crt:/cricket-ca.pem:ro)
fi
# Isolate connection failure from dump failure and avoid Docker entrypoint
# argument rewriting. The readonly role must be able to read public schema.
if ! docker run "${docker_opts[@]}" --entrypoint sh postgres:18 -c 'exec psql --no-psqlrc --dbname="$BACKUP_DATABASE_URL" --set=ON_ERROR_STOP=1 --set=VERBOSITY=verbose --tuples-only --no-align --command="SELECT 1"' > "$tmp/probe" 2>"$tmp/probe.log"; then
  echo 'Database connection preflight failed.' >&2; diagnose "$tmp/probe.log"; exit 1
fi
grep -qx 1 "$tmp/probe" || { echo 'Unexpected database preflight response' >&2; exit 1; }
echo 'Database connection preflight passed.'
if ! docker run "${docker_opts[@]}" --entrypoint sh postgres:18 -c 'exec pg_dump --dbname="$BACKUP_DATABASE_URL" --format=custom --schema=public --no-owner --no-acl' > "$tmp/db.dump" 2>"$tmp/dump.log"; then
  echo 'Database export failed after successful connection.' >&2; diagnose "$tmp/dump.log"; exit 1
fi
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
