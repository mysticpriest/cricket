# Free encrypted PostgreSQL backups
The app stays on Render Free and Neon Free. No paid backup subscription, Render cron service or expiring trial is needed. This workflow uses GitHub Actions standard runners and seven-day encrypted artifacts. GitHub free storage limits apply; check billing usage and keep paid spending disabled. Scheduled GitHub jobs may be delayed or disabled on inactive public repositories (typically after 60 days); this is a best-effort daily copy, not a production SLA.

## Activate once
In https://github.com/mysticpriest/cricket/settings/secrets/actions add:
* BACKUP_DATABASE_URL — direct Neon connection URL for the dedicated cricket_backup_reader role (disable pooling). Keep the database password private. This role has SELECT on app tables and sequences, not mutation privileges. The app's owner connection stays unchanged.
* BACKUP_PASSPHRASE — independently generated random 32+ character passphrase (prefer 48+ random characters). Store it in a password manager outside GitHub. Without it recovery is impossible. Do not reuse the database password or put either secret in code, issues, chats, or logs.

Then open Actions > Encrypted Cricket database backup > Run workflow. Confirm the run succeeded and download the encrypted artifact. The workflow runs daily at 02:23 UTC and retains seven days. It fails closed without secrets, rejects pooled or non-TLS production URLs, uses certificate validation, checks archive contents, checks decrypt/compare, enforces 20 MiB per file, and uploads only AES-256 encrypted archives. No raw backups are committed. The source repository is public; treat its encrypted artifacts as publicly accessible ciphertext. Do not activate with weak secrets. For real client data, prefer private independent backup storage and verified access policies.

## Restore drill
Download an encrypted artifact and store it outside GitHub. On a trusted machine with GnuPG and PostgreSQL 18 tools, use:
gpg --output cricket.dump --decrypt cricket-YYYYMMDDTHHMMSSZ.dump.gpg
pg_restore --list cricket.dump > restore-list.txt
# In the list, comment out the SCHEMA - public entry with a leading semicolon if the target already has an empty public schema.
pg_restore --use-list=restore-list.txt --exit-on-error --no-owner --no-acl --dbname="DIRECT_TEST_DATABASE_URL" cricket.dump
Use an empty, separate isolated database, never the live production database. Supply credentials via a private environment variable or password file, not a shared terminal or shell history. Recreate required database roles and grants separately; archives cover the public schema, not roles, Neon infrastructure, or Render environment variables. Check record counts, logins, and campaign reports. Retain periodic encrypted copies offline. Remove decrypted dumps securely from the test environment.

CI verifies a real encrypted backup, decrypts it, restores a separate PostgreSQL 18 database, checks a synthetic row and inserts a new identity-generated row. CI never uses production credentials.
