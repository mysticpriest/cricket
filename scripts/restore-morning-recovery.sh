#!/usr/bin/env bash
# One-time emergency recovery. No source database access; target is a newly created project only.
set -euo pipefail
umask 077
: "${CRICKET_RECOVERY_DATABASE_URL:?Add CRICKET_RECOVERY_DATABASE_URL in GitHub Actions secrets}"
: "${BACKUP_PASSPHRASE:?Encrypted backup passphrase unavailable}"
: "${RECOVERY_ARTIFACT_DIR:?Missing downloaded artifact directory}"
expected_host="ep-aged-mountain-bez3cgyq.c-9.us-east-2.aws.neon.tech"
export expected_host
# Validate both project and database, enforce TLS verification, and never print the URI.
if ! CRICKET_RECOVERY_DATABASE_URL="$(node -e 'try { const u=new URL(process.env.CRICKET_RECOVERY_DATABASE_URL); if(!["postgres:","postgresql:"].includes(u.protocol)||u.hostname!==process.env.expected_host||u.pathname!=="/neondb"||!u.password||!["neondb_owner"].includes(decodeURIComponent(u.username))) process.exit(1); u.searchParams.set("sslmode","verify-full"); u.searchParams.set("sslrootcert","/cricket-ca.pem"); u.searchParams.delete("sslcert"); u.searchParams.delete("sslkey"); u.searchParams.delete("channel_binding"); u.searchParams.set("connect_timeout","25"); console.log(u.toString()); } catch {process.exit(1)}')"; then
  echo 'Recovery URL must be the direct neondb_owner URI for the specific new project.' >&2; exit 1
fi
export CRICKET_RECOVERY_DATABASE_URL
# Validate the rewritten URL before passing it to a disposable client.
if [[ -z "$CRICKET_RECOVERY_DATABASE_URL" ]]; then echo 'Invalid or missing new recovery database URL.' >&2; exit 1; fi
test -s /etc/ssl/certs/ca-certificates.crt
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
mapfile -d '' -t files < <(find "$RECOVERY_ARTIFACT_DIR" -type f -name '*.dump.gpg' -print0)
if [[ ${#files[@]} != 1 ]]; then echo 'Expected exactly one encrypted morning backup.' >&2; exit 1; fi
printf '%s' "$BACKUP_PASSPHRASE" > "$scratch/passphrase"
if ! gpg --batch --yes --pinentry-mode loopback --passphrase-file "$scratch/passphrase" --decrypt "${files[0]}" > "$scratch/db.dump" 2>"$scratch/decrypt.log"; then
  echo 'Backup authentication/decryption failed; no database writes.' >&2; exit 1
fi
rm -f "$scratch/passphrase"
echo 'Validated decryption of the morning backup.'
if ! docker run --rm -i postgres:18 pg_restore --list < "$scratch/db.dump" > "$scratch/toc" 2>"$scratch/toc.log"; then
  echo 'Backup archive validation failed; no database writes.' >&2; exit 1
fi
grep -q 'TABLE DATA' "$scratch/toc"
# Neon creates public by default. Preserve that schema and recreate only the archive objects inside it.
grep -v ' SCHEMA - public ' "$scratch/toc" > "$scratch/restore.list"
target_docker=(--rm --network host -e CRICKET_RECOVERY_DATABASE_URL -v /etc/ssl/certs/ca-certificates.crt:/cricket-ca.pem:ro -v "$scratch:/restore:ro")
target_sql() {
  docker run -i "${target_docker[@]}" --entrypoint sh postgres:18 -c 'exec psql --no-psqlrc --dbname="$CRICKET_RECOVERY_DATABASE_URL" --set=ON_ERROR_STOP=1 --tuples-only --no-align'
}
# A retry against a nonempty destination must fail closed. Never overwrite existing data.
if ! echo "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';" | target_sql > "$scratch/preflight" 2>"$scratch/preflight.log"; then
  echo 'Recovery connection failed. Check the new project direct owner URI and TLS.' >&2; exit 1
fi
if ! grep -qx '0' "$scratch/preflight"; then echo 'Recovery database is not empty; refusing overwrite.' >&2; exit 1; fi
echo 'Verified new recovery database is empty.'
# Restore all schema, rows, and sequence state. Transaction rolls back on any error.
if ! docker run "${target_docker[@]}" --entrypoint sh postgres:18 -c 'exec pg_restore --dbname="$CRICKET_RECOVERY_DATABASE_URL" --no-owner --no-acl --exit-on-error --single-transaction --use-list=/restore/restore.list /restore/db.dump' > "$scratch/restore.log" 2>&1; then
  echo 'Restore failed; transaction rolled back. Raw logs suppressed to protect backup data.' >&2; exit 1
fi
echo 'Restored encrypted backup in a single transaction.'
# Only aggregate verification, never report user emails, hashes, secrets, or lead data.
if ! cat <<'SQL' | target_sql > "$scratch/check" 2>"$scratch/check.log"; then
SELECT CASE WHEN (SELECT count(*) FROM offices WHERE lower(trim(name))='clover official')=1
 AND (SELECT count(*) FROM users u JOIN offices o ON o.id=u.office_id WHERE lower(trim(o.name))='clover official')>0
 THEN 'CLOVER_OK' ELSE 'CLOVER_NOT_VERIFIED' END;
SQL
  echo 'Post-restore verification failed. Do not connect production.' >&2; exit 1
fi
if ! grep -qx 'CLOVER_OK' "$scratch/check"; then echo 'Clover Official office and employee verification failed. Do not connect production.' >&2; exit 1; fi
echo 'Clover Official office and employee accounts verified. Recovery database ready.'

# Authorized one-time morning recovery.
