# Cricket storage and recovery operations

Production must remain in maintenance mode for the initial migration. There are
three separate operations: an independent encrypted database backup, a verified
copy to a private bucket, and a future metadata cutover. No utility in this
release removes live CRM records or inline file data.

## Repair the encrypted backup

1. Use the current production branch's direct Neon PostgreSQL endpoint. Use
   a dedicated login named `cricket_backup_reader` (not the application owner).
   Create a least privilege SQL role while connected as the database owner:
   `CREATE ROLE cricket_backup_reader LOGIN NOINHERIT NOCREATEDB NOCREATEROLE;`
   use psql's interactive `\\password cricket_backup_reader` to set a unique
   strong password without storing it in source, history, or logs.
2. Give it CONNECT on `neondb`, USAGE on public, SELECT on all public tables
   and sequences, plus default SELECT privileges on future tables/sequences
   created by the application database owner. Validate role memberships and
   effective privileges; do not grant owner or superuser privileges. Optionally
   set default_transaction_read_only=on as defense in depth.
3. In the repository Actions secrets, update `BACKUP_DATABASE_URL` to the
   direct TLS URL for this role on the current branch. Preserve the existing
   `BACKUP_PASSPHRASE` so prior archives remain decryptable. In repository
   Actions variables set `BACKUP_EXPECTED_HOST` to the exact direct host,
   without scheme, port, or credentials. The backup aborts on a target mismatch.
4. Run the encrypted backup workflow manually and verify that the connection,
   export, encryption, decrypt-check and artifact upload all succeed. Test a
   restore in a fresh isolated database, not on production. Keep the passphrase
   and encrypted artifacts separately, and retain the existing Neon snapshot.

## Cloud file staging

Provision a private Neon bucket named cricket-cloud. Never make it public.
Use a dedicated branch-scoped, storage-only credential. Set AWS_ENDPOINT_URL_S3,
AWS_REGION, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY and CRICKET_CLOUD_BUCKET
in the operator's secret environment. Set BACKUP_DATABASE_URL to the read-only
direct production URI and BACKUP_EXPECTED_HOST to its verified direct hostname. Test in a disposable environment first. Use `npm install`.

```
node scripts/stage-cloud-storage.js --office=1
# After a successful independent backup and restore rehearsal:
# Set CRICKET_STAGE_CONFIRM=COPY_ONLY in the operator environment
node scripts/stage-cloud-storage.js --office=1 --copy
```

The office ID is an example, not a production identifier. Use the intended office's
verified ID. The default invocation reads metadata only. Copy mode checks the
source byte count and SHA-256, uses office-scoped immutable keys with conditional
object creation, and downloads the object to verify it before reporting success.
The batch is capped at 50 files or 5 MiB, whichever comes first. If more=true,
pass --after= followed by the reported nextAfter UUID on the next run. Repeating
a copy is safe when the existing object matches. A mismatch stops the operation.
No files, shares, or PostgreSQL metadata are changed by this command. The app
continues using its existing inline file storage until a later cutover. Database
and object storage can share the provider's transfer quota; moving blobs is not
a guarantee of egress savings. An independent recovery strategy for object-backed
files is required before removing inline bytes.

## Historical outbound call export

Use the same read-only database connection. Set a distinct, strong 32+ character
CRICKET_ARCHIVE_PASSPHRASE in the secret environment; preserve it securely offline.
Choose a cutoff at least 30 days ago. For example:

```
node scripts/archive-crm-history.js --office=1 --before=2026-09-01 --out=history-1.crarchive
node scripts/archive-crm-history.js --decrypt=history-1.crarchive --out=history-1-private.json
```

Output is exclusively created (will not overwrite an existing file) with owner-only
permissions. The encrypted export contains up to 500 historical outbound call
activity rows and a manifest, compressed and authenticated with AES-256-GCM.
The command verifies the archive before writing it. For subsequent batches when
more=true, pass --after-time= and --after-id= from the reported next cursor, retaining
the exact office and cutoff. Decryption creates sensitive plaintext: use only a
trusted private workspace and remove it when finished. The archive is not a full
database backup, and is not automatically restored into Cricket. It preserves
historical activity as an export; no CRM records, call counters, suppressions,
provider attempts, employee accounts, or office settings are removed. Do not
purge data until a separate, verified restore and retention policy is in place.
