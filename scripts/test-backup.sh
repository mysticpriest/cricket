#!/usr/bin/env bash
# Only disposable test databases, never Neon.
set -euo pipefail
umask 077
container="cricket-backup-ci-${GITHUB_RUN_ID:-local}"
tmp="$(mktemp -d)"
trap 'docker rm -f "$container" >/dev/null 2>&1 || true; rm -rf "$tmp"' EXIT
docker run -d --name "$container" -p 127.0.0.1::5432 -e POSTGRES_PASSWORD=test-password -e POSTGRES_DB=cricket_source postgres:18 >/dev/null
for i in $(seq 1 60); do if docker exec "$container" pg_isready -h 127.0.0.1 -U postgres -d cricket_source >/dev/null 2>&1; then break; fi; sleep 1; done
docker exec "$container" pg_isready -h 127.0.0.1 -U postgres -d cricket_source >/dev/null
docker exec "$container" psql -v ON_ERROR_STOP=1 -U postgres -d cricket_source -c "CREATE TABLE records(id bigserial primary key, value text NOT NULL); INSERT INTO records(value) VALUES ('synthetic-test-only'); CREATE ROLE backup_reader LOGIN PASSWORD 'read-only-test-password'; GRANT CONNECT ON DATABASE cricket_source TO backup_reader; GRANT USAGE ON SCHEMA public TO backup_reader; GRANT SELECT ON ALL TABLES IN SCHEMA public TO backup_reader; GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO backup_reader;" >/dev/null
port="$(docker port "$container" 5432/tcp | head -n 1 | cut -d: -f2)"
export BACKUP_DATABASE_URL="postgresql://backup_reader:read-only-test-password@127.0.0.1:$port/cricket_source" BACKUP_TEST_MODE=1 BACKUP_PASSPHRASE="synthetic-ci-passphrase-not-a-real-secret-12345" BACKUP_OUTPUT_DIR="$tmp/out"
bash scripts/backup-postgres.sh
printf '%s' "$BACKUP_PASSPHRASE" > "$tmp/pass"
gpg --batch --yes --pinentry-mode loopback --passphrase-file "$tmp/pass" --decrypt "$tmp"/out/*.dump.gpg > "$tmp/restore.dump" 2>/dev/null
docker exec "$container" createdb -U postgres cricket_restore
# The isolated fixture database is empty. Remove its default schema so the archive can recreate it.
docker exec "$container" psql -v ON_ERROR_STOP=1 -U postgres -d cricket_restore -c "DROP SCHEMA public;" >/dev/null
docker exec -i "$container" pg_restore -U postgres -d cricket_restore --no-owner --no-acl --exit-on-error < "$tmp/restore.dump"
count="$(docker exec "$container" psql -U postgres -d cricket_restore -Atc "SELECT count(*) FROM records WHERE value='synthetic-test-only'")"
test "$count" = 1
docker exec "$container" psql -U postgres -d cricket_restore -v ON_ERROR_STOP=1 -c "INSERT INTO records(value) VALUES ('new-record');" >/dev/null
echo 'Backup/restore verified on PostgreSQL 18; sequence and data restored.'
