# Argus

Standalone observability & QA dashboard **backend** for the LiveKit interview agent
(`ai-assessment`). It ingests **native LiveKit events** from the agent, receives **LiveKit
Cloud webhooks**, records **audio** via its own egress, and runs **active analysis**
(question-coverage re-check, completion check, behaviour flags) — all **independent of the
existing sia/api**.

Fully serverless / free-tier: **Next.js on Vercel** + **Supabase** (Postgres, Storage,
Queues/pgmq, Edge Functions, Cron). No servers to host.

> Backend-only for now. The dashboard UI is a separate follow-up.

## Architecture

```
agent (observer SDK) ─POST─►  /api/ingest/events ─┐
LiveKit Cloud ───webhook──►   /api/livekit/webhook ┼─► Supabase Postgres
                                                   │   + Storage (audio egress)
                                                   └─► pgmq ─► analyze Edge Fn (Cron)
                                                                └─► Claude analyses
```

Everything correlates by **room name**. See the full design in the plan file.

## Layout

| Path | What |
|------|------|
| `app/api/ingest/events/route.ts` | Ingestion endpoint for the observer SDK |
| `app/api/livekit/webhook/route.ts` | LiveKit webhook receiver + egress start |
| `app/api/sessions/...` | Read APIs (list / detail / signed recording URL) |
| `lib/*.ts` | Supabase client, zod schema, auth, LiveKit, pgmq, ingest logic |
| `supabase/migrations/*.sql` | Schema + pgmq queue + cron schedule template |
| `supabase/functions/analyze/index.ts` | Scheduled analysis worker (Deno) |
| `sdk-python/argus/` | Agent-side observer SDK (drop into the agent) |

## Setup

1. **Supabase project** (free tier). Run migrations:
   ```bash
   supabase db push        # or paste supabase/migrations/0001_init.sql in the SQL editor
   ```
   Enable **Queues** (pgmq), and create a **Storage bucket** named `recordings`.
2. **Env**: copy `.env.example` → `.env.local`, fill Supabase + LiveKit + OpenAI values.
3. **Run locally**:
   ```bash
   npm install
   npm run dev
   ```
4. **LiveKit webhook**: in LiveKit Cloud, point a webhook at
   `https://<deploy>/api/livekit/webhook`.
5. **Analysis function** (OpenAI: `gpt-4o-mini` / `gpt-4o`). Get a token at
   https://supabase.com/dashboard/account/tokens, then:
   ```bash
   SUPABASE_ACCESS_TOKEN=sbp_xxx bash scripts/deploy-function.sh
   ```
   This links the project, sets `OPENAI_API_KEY` + model secrets, and deploys.
   `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` are auto-provided to functions.
   Then apply `supabase/migrations/0002_schedule_analysis.sql` (fill the placeholders) to
   schedule the drain every minute via pg_cron.

## Tests

```bash
npm run typecheck
npm test                                  # web app unit tests (Vitest, *.test.ts next to the code)
deno test supabase/functions/_shared/     # code shared with the Edge Functions
```

CI (`.github/workflows/ci.yml`) runs all three on every pull request.

## Wiring the observer into the agent

In the agent repo, install the SDK (`pip install -e path/to/sdk-python`) and add — this is
**purely additive**, it does not change interview behavior:

```python
from argus import Observer

observer = Observer(
    base_url=os.environ["OBSERVER_INGEST_URL"],   # the deployed dashboard backend
    api_key=os.environ["OBSERVER_INGEST_KEY"],     # == INGEST_API_KEY on the backend
    room_name=ctx.room.name,
)
observer.set_metadata(
    candidate_name=metadata["talent_name"],
    agent_name=metadata["agent_name"],
    interview_type=metadata["interview_type"],
    fixed_questions=[q["question_text"] for q in metadata.get("fixed_questions", [])],
    raw=metadata,  # include the call video's S3 URL here for playback in Argus
)
observer.attach(session, ctx)   # registers native @session.on / @ctx.room.on listeners
```

**Agent profile:** each workspace tells Argus how to read its agent under
**Settings → Agent**: which tool calls are flags, which call marks the session complete,
and whether to re-check question coverage.
Start from a preset (Sia, or Generic for any voice agent) and edit on top of it.

**Call video playback:** if job metadata includes the video's S3 URL (by default under
`recording_url`, e.g. `https://my-call-videos.s3.us-east-1.amazonaws.com/...mp4`), Argus
presigns it for the dashboard player. Each workspace sets its bucket, region, metadata
field and a read-only access key (`s3:GetObject` on that bucket) under **Settings → Agent**.
The key is stored server-side in `workspace_settings` (service role only) and never sent
back to the browser.

Encode call MP4s with `ffmpeg -movflags +faststart` so playback starts quickly
(moov atom at the front of the file). Argus presigns the object as-is; it cannot relocate
the moov atom server-side.

The SDK captures tool calls (the completion check, flag tools) and proctoring flags from
the native `function_tools_executed` events; the workspace's agent profile decides what
they mean. No wiring into the agent's own tools.

**What analysis checks:** whether the session completed (rule-based, from the completion
tool), whether every fixed question was asked (an AI pass over what the agent said, one
question at a time), and two rule-based flags: `closed_early` (the completion tool sent the
agent back) and `talked_over` (the agent started speaking with the person and was cut
short, from LiveKit's speaking times). See `supabase/functions/_shared/signals.ts`.

## Auth (dashboard sign-in)

Supabase Auth owns the users (`auth.users`); `0003_auth_profiles.sql` adds a `profiles`
mirror auto-populated on sign-up. Two methods are wired:

- **Magic link (email)** — works with **zero external config**. Just set the redirect URLs
  below.
- **Google** — needs a Google Cloud OAuth client. In Supabase: *Authentication → Providers →
  Google*, paste the Client ID/Secret. Add `https://<project>.supabase.co/auth/v1/callback`
  as an authorized redirect URI in Google Cloud.

In Supabase *Authentication → URL Configuration*, set **Site URL** to your deploy origin and
add `http://localhost:3000/auth/callback` + `https://<deploy>/auth/callback` to redirect
allow-list.

Routes: `/login` (Google + magic link), `/auth/callback` (code exchange), `/dashboard`
(protected by `proxy.ts`). API routes are excluded from the auth proxy — they use
their own keys.

## API

| Method | Path | Notes |
|--------|------|-------|
| POST | `/api/ingest/events` | Bearer `INGEST_API_KEY`; body `{ events: [...] }` |
| POST | `/api/livekit/webhook` | LiveKit-signed; verified via `WebhookReceiver` |
| GET | `/api/sessions` | `?status=`, `?limit=` |
| GET | `/api/sessions/{id}` | session + transcript + flags + analyses + timeline |
| GET | `/api/sessions/{id}/recording` | short-lived signed audio URL (Supabase egress) |
| GET | `/api/sessions/{id}/interview-recording` | presigned interview video URL (AWS S3 from metadata) |
| GET | `/api/health` | liveness |
