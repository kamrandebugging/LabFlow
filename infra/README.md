# LabFlow — Infrastructure

Docker Compose configuration, Caddyfile ingress reverse-proxy configuration, and deployment scripts.
See `docs/01-architecture-overview.md` §15 and `docs/08-security-and-cross-cutting.md`.

## Backups

The rules are Doc 08 §12. The worker runs `platform.nightly_backup` at 02:30
Asia/Karachi. Each set lands in `backups/daily/<date>/` (and, on Sundays,
`backups/weekly/<date>/`) with a `manifest.txt` that says `complete` or `partial`.

### Set up once per server

1. On your own computer, not the server, run `age-keygen -o labflow-backup.key`.
   Keep that file on an encrypted disk plus one offline copy. **If both copies
   are lost, no backup can ever be read.**
2. Create a separate private bucket for backups.
3. Set these in the server's `.env`, then `docker compose up -d`:
   - `BACKUP_BUCKET_NAME`: the bucket from step 2
   - `R2_ENDPOINT_URL`: `https://<account>.r2.cloudflarestorage.com`
   - `AGE_RECIPIENT_BACKUP`: the **public** key (`age1...`) printed in step 1
   - `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` must be allowed to write to it
4. Run one now and check that it says complete:

   ```sh
   docker compose exec worker python manage.py run_backup
   ```

### Restore test, every month

The private key is piped in, never copied to the server. The restore goes into a
new database, compares every table's row count, checks that every report file is
in the archive, and records the result in the platform audit log.

```sh
docker compose exec -T worker python manage.py restore_backup \
  daily/2026-12-26 --into restore_check --drop < labflow-backup.key
```

The command refuses the live database and any database that already exists.
