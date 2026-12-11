# Argus — Deployment & Migration Reference

## Project

| Key | Value |
|-----|-------|
| Supabase project | `nvtthdxgguceecoojjhh` |
| Region | `ap-northeast-2` (Seoul) |
| Dashboard | https://supabase.com/dashboard/project/nvtthdxgguceecoojjhh |

---

## Running migrations

`scripts/apply-migrations.mjs` applies the files in `supabase/migrations` that the
database hasn't had yet. It records each one in `supabase_migrations.schema_migrations`
(the table the Supabase CLI uses), and runs each file in its own transaction together
with that record, so a failed migration leaves nothing behind and is tried again next time.

```bash
export SUPABASE_ACCESS_TOKEN=sbp_...          # or DATABASE_URL=postgresql://...
node scripts/apply-migrations.mjs             # list applied and pending (read-only)
node scripts/apply-migrations.mjs --apply     # apply the pending files in order
```

With a token it uses the Management API, for the project in `SUPABASE_PROJECT_REF`
or the `SUPABASE_URL` in `.env.local`.

- Prod has every migration up to 0034 recorded (they were applied by hand before the
  runner tracked them).
- A migration you run by hand (for example `CREATE INDEX CONCURRENTLY`, which can't run
  inside a transaction) is recorded with `--mark <version>`; it marks every pending file
  up to that version as applied without running it.
- If a migration needs data that code reads, apply it before merging the code.
- Older files with `<PROJECT_REF>` / `<SERVICE_ROLE_KEY>` placeholders stop the runner on a
  new database: fill them in, run them by hand, then `--mark` them.

---

## Deploying Edge Functions

Use `scripts/deploy-via-api.sh`. It uploads each function together with `supabase/functions/_shared/` (code the app also uses, such as `agent-profile.ts`), which the single-file API calls below cannot do. `SKIP_SECRETS=1` deploys code without re-pushing secrets from `.env.local`:

```bash
SUPABASE_ACCESS_TOKEN=sbp_... SKIP_SECRETS=1 bash scripts/deploy-via-api.sh analyze
```

Shared code is tested with Deno: `deno test supabase/functions/_shared/`.

The calls below upload a single `index.ts` and only suit functions that import nothing from `_shared`.

The Supabase CLI bundles inside Docker and the upload step fails in this environment. Use the Management API directly instead.

### Create a new function

```bash
FUNC_BODY=$(base64 -i supabase/functions/<name>/index.ts | tr -d '\n')

curl -X POST \
  "https://api.supabase.com/v1/projects/nvtthdxgguceecoojjhh/functions" \
  -H "Authorization: Bearer <SUPABASE_PERSONAL_ACCESS_TOKEN>" \
  -H "Content-Type: application/json" \
  -d "{\"slug\":\"<name>\",\"name\":\"<name>\",\"verify_jwt\":true,\"body\":\"$FUNC_BODY\"}"
```

### Update an existing function

```bash
FUNC_BODY=$(base64 -i supabase/functions/<name>/index.ts | tr -d '\n')

curl -X PATCH \
  "https://api.supabase.com/v1/projects/nvtthdxgguceecoojjhh/functions/<name>" \
  -H "Authorization: Bearer <SUPABASE_PERSONAL_ACCESS_TOKEN>" \
  -H "Content-Type: application/json" \
  -d "{\"body\":\"$FUNC_BODY\"}"
```

### Set / update secrets

```bash
curl -X POST \
  "https://api.supabase.com/v1/projects/nvtthdxgguceecoojjhh/secrets" \
  -H "Authorization: Bearer <SUPABASE_PERSONAL_ACCESS_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '[{"name":"MY_SECRET","value":"my-value"}]'
```

Personal access tokens live at https://supabase.com/dashboard/account/tokens.

---

## Deployed Edge Functions

| Function | Schedule (pg_cron) | Purpose |
|----------|-------------------|---------|
| `analyze` | `*/5 * * * *` | Drain analysis queue, run LLM analyses |
| `purge`   | `0 2 * * *` (2 AM UTC) | Delete sessions older than `RETENTION_DAYS` (default 90) + storage files. `verify_jwt=false`; checks the bearer against `CRON_SECRET` |

### Verify cron jobs in DB

```sql
SELECT jobname, schedule FROM cron.job;
```

---

## Cron jobs (pg_cron)

Add a new cron job:
```sql
select cron.schedule(
  'my-job-name',
  '0 3 * * *',   -- cron expression
  $$ select net.http_post(url:='https://nvtthdxgguceecoojjhh.functions.supabase.co/<fn>', headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer <SERVICE_ROLE_KEY>'), body:='{}'::jsonb); $$
);
```

Remove a cron job:
```sql
select cron.unschedule('my-job-name');
```

---

## Next.js app (Vercel or local)

```bash
npm run dev       # local dev
npm run build     # type-check + build
```

Environment file: `.env.local` (gitignored). Copy from `.env.example` for new setups.
