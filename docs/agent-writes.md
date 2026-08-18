# E05 — Enable Agent writes

| Field | Value |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-08-18 |
| **PR** | E05 |
| **Depends on** | E04 (Fly files), B07 (run/invocation routes), **F02** (catalog on prod) |
| **Does not wait for** | F03 (web `TIMELINE_DATA_SOURCE=api`) |
| **Related** | `docs/architecture.md` Key Decision 21, §Agent, §Observability, §Rollout; `docs/promote.md` |

First **live** daily run on Fly **after** F02 promote. Incremental only. Committed `infra/fly/agent/fly.toml` stays `AGENT_WRITES_ENABLED = "false"` until a human enables. Rollback is the flag or stopping the Machine.

---

## Decision

Two flags, same name, two apps. Both stay false until this runbook.

| App | Flag meaning when `true` |
| --- | --- |
| `space-centre-agent` | `python -m agent` POSTs `/v1/internal/*` |
| `space-centre-api` | `:batch` returns **409** `{ "error": "agent_live" }` |

| Do | Do not |
| --- | --- |
| Run this **after** F02 verify | Enable writes on empty / seed-only prod |
| Dry-run on Fly first (`false` on the Agent) | Commit `true` in `fly.toml` |
| Flip the **API** flag first, then the Agent | Enable the Agent while `:batch` is still open |
| Human `fly secrets set` | Treat a deploy as go-live **or** rollback — secrets override `[env]` |
| Incremental daily (`--limit` 50) | Historical backfill / `--backfill` |
| Set the Agent flag `false` **and** `fly machine stop` if a run may be in flight | `:batch` over a live Agent |

Python never receives `DATABASE_URL`. The Agent writes only through `SC_API_BASE` (`http://space-centre-api.internal:8081`) with `SC_SERVICE_TOKEN` (`launches:write`).

**Unset is not the same on both sides.** Agent CLI: unset `AGENT_WRITES_ENABLED` is **live** (local `python -m agent` still writes unless `--dry-run`). API `parseEnvFlag`: unset / anything other than `true`/`1` is **false**. Prod Agent is safe because `fly.toml` `[env]` pins `"false"`. Do not delete that line.

---

## Preconditions

1. **F02 is done** on this prod. `docs/promote.md` Verify passed. Spot-check a researched `public_id` (COSPAR or `sc-` slug), not only `sc-synth-*`.
2. Fly `space-centre-api` is up. `GET /v1/ready` is 200. One Machine (Decision 19).
3. Both flags are still **false**. E05 has not flipped them.

The API Machine is always on; ssh is fine. The Agent is a scheduled Machine (`[[restart]] policy = "never"`) and is **stopped** between `daily` buckets. Do not `fly ssh console` it — that needs a running process, and `fly machine start` to make ssh work **runs** `python -m agent`. `fly secrets list` shows names only.

```text
# API (always-on)
fly ssh console -a space-centre-api -C "printenv AGENT_WRITES_ENABLED"

# Agent — committed [env], then confirm the enable secret is not set
fly config env -a space-centre-agent
fly secrets list -a space-centre-agent
```

API `printenv` should be empty or `false`. Agent `fly config env` should show `AGENT_WRITES_ENABLED=false` from `[env]`. `AGENT_WRITES_ENABLED` must be **absent** from `fly secrets list` on the Agent. If the API is `true` or the Agent secret name is listed, stop — someone already enabled writes. After a later secret flip, the runtime proof is the next start’s stdout `"dry_run"` (see Dry-run / Enable), not ssh.

4. `space-centre-agent` image is deployed from the repo root. Schedule is the Machine **`daily` interval bucket**, not 06:00 UTC. Restarts are **off**.

```text
fly deploy --config infra/fly/agent/fly.toml --dockerfile infra/docker/agent.Dockerfile --ha=false
fly machine update --schedule=daily
```

Do not use bare `fly machine run` — it ignores `[env]`.

5. Agent secrets set (names only — never commit values): `XAI_API_KEY`, `LL2_API_KEY`, `SC_SERVICE_TOKEN`. `SC_API_BASE` is `[env]` `http://space-centre-api.internal:8081` (6PN IPv6, `http://`, never `https://`).
6. API writer routes exist: `POST/GET/PATCH /v1/internal/agent/runs`, `POST /v1/internal/agent/invocations`, `POST /v1/internal/maintenance/prune-usage`.

---

## Dry-run on Fly

Leave **both** flags false. Start the scheduled Machine once and read logs. Writes are skipped; public GETs still happen.

```text
fly machines list -a space-centre-agent
fly machine start <id> -a space-centre-agent
fly logs -a space-centre-agent
```

`cli.main` sets `space_centre_agent` to INFO on stdout. Expect `dry-run skip POST|PATCH|PUT /v1/internal/...` (including `.../agent/runs` and `.../maintenance/prune-usage`) and one JSON object per launch (`"event": "launch"`). The last stdout line is `cli.main`’s report: `"dry_run": true` (plus `ok`, `counts`, `model`, `api_base`). That last object has **no** `service` / `event` keys — do not grep `event=run` for the process result. Exit 0. **No** new `agent_runs` row — `start_run` is a write.

Review the skip lines’ paths and `Idempotency-Key` values (`agent-{date}-{launch_public_id}-{prompt_tag}`). A failed dry-run exits 1; the next daily start continues from the last **successful** cursor (none yet).

Do not flip flags until those skip keys look like the incremental set you meant to write.

---

## Enable (human only)

API first, so `:batch` cannot race the first live POSTs. Then the Agent. Secrets override `[env]`; a later `fly deploy` of the Agent does **not** turn writes off if the secret is still `true`.

```text
# 1. Close :batch
fly secrets set AGENT_WRITES_ENABLED=true -a space-centre-api

# 2. Confirm the API process sees it (Fly restarts the Machine on secret set)
fly ssh console -a space-centre-api -C "printenv AGENT_WRITES_ENABLED"
```

Expect `true`. An unauthenticated `:batch` on the tunnel is still **401**. With `SC_ADMIN_TOKEN` it is **409** `{ "error": "agent_live" }` — not **403**.

```text
# 3. Open Agent POSTs
fly secrets set AGENT_WRITES_ENABLED=true -a space-centre-agent
```

The Agent is not an HTTP app. The secret applies on the **next** Machine start (daily bucket or the command below). `writes_enabled()` is read once in `cli.main`; flipping the secret does not preempt a process that already started.

```text
# 4. First live run (or wait for the next daily start)
fly machine start <id> -a space-centre-agent
fly logs -a space-centre-agent
```

Expect **no** `dry-run skip` on writes. Per-launch `"event": "launch"` JSON still appears. The last stdout line is the `cli.main` report with `"dry_run": false` and `"ok": true`. Exit 0. A successful run **PATCHes** the run to `status=succeeded` (cursor + counts) and then **POSTs** `/v1/internal/maintenance/prune-usage`.

On unhandled exception the Agent PATCHes `status=failed` and exits 1. Fly does not restart it. The next daily start retries failed candidates (upserts are idempotent) from the last **successful** cursor.

---

## Verify

Laptop is not on 6PN. Tunnel the full-app listener (same as F02):

```text
fly proxy 8081:8081 -a space-centre-api
```

```text
# bash
export SC_API_BASE=http://127.0.0.1:8081
export SC_SERVICE_TOKEN=<launches:write key>

curl -sS -H "Authorization: Bearer $SC_SERVICE_TOKEN" \
  "$SC_API_BASE/v1/internal/agent/runs?status=succeeded&limit=1"

# PowerShell
$env:SC_API_BASE = "http://127.0.0.1:8081"
$env:SC_SERVICE_TOKEN = "<launches:write key>"
curl.exe -sS -H "Authorization: Bearer $env:SC_SERVICE_TOKEN" `
  "$env:SC_API_BASE/v1/internal/agent/runs?status=succeeded&limit=1"
```

This list is the incremental **cursor-read**: `?status=succeeded` **drops** succeeded rows whose cursor is null/empty (nothing advanced). Expect `items[0]` with `status=succeeded`, a **non-empty** `cursor`, `finished_at`, and `counts` (`launches_touched`, `invocations`, `errors`). Empty `items` means no cursor to resume from — the process may still have exited 0. Do not treat empty as green, and do not page yet.

Spot-check a touched launch on the public tree (no service key):

```text
curl -sS "https://<public-host>/v1/launches/<public_id>"
```

Failure\* summaries stay `needs_review` and never take `is_current` (Decision 20). Leave `TIMELINE_DATA_SOURCE=fixtures` until F03.

---

## Prune

The daily Agent is the 90-day janitor. After a **successful** run only:

`POST /v1/internal/maintenance/prune-usage` (`launches:write`)

- Deletes `usage_events` with `occurred_at < now() - 90d`
- Deletes **expired** `idempotency_keys` (24h TTL)
- Returns `{ usageEventsDeleted, idempotencyKeysDeleted }`
- Idempotency-Key: `agent-{date}-maintenance-prune-usage`

Failed runs skip prune. The next success catches up. This route does **not** clear a live memoized `409` `agent_live` — see `docs/promote.md`.

Do not cron prune from a laptop. Do not give Python a DSN and `DELETE` the tables.

---

## Telemetry and alerts

Run records live on the API (not in Agent-local files):

| Record | Route | What |
| --- | --- | --- |
| `agent_runs` | `POST/GET/PATCH /v1/internal/agent/runs` | `id`, `status`, `started_at`, `finished_at`, `cursor`, `previous_cursor`, `counts`, `error` |
| `prompt_invocations` | `POST /v1/internal/agent/invocations` | `run_id`, `launch_id`, `tag`, `prompt_hash`, `model`, `tokens_in`, `tokens_out`, `ok`, `error` |

Stdout is structured JSON (Fly collects): `dry-run skip …` lines, one `"event": "launch"` object per launch, and `cli.main`’s final report (`dry_run`, `ok`, `counts`). Never log `XAI_API_KEY`, `LL2_API_KEY`, or `SC_SERVICE_TOKEN`.

**v1 alert this PR owns:** no `agent_runs` **cursor-read** hit in **36 h**.

The `daily` bucket is not a wall-clock minute, so 24 h is too tight. 36 h is one missed daily plus slack. Failed rows do not count. `GET ?status=succeeded&limit=1` is the cursor-read: it **omits** succeeded rows with a null/empty cursor, so empty `items` is “no resume cursor”, not “the job never ran.” Arm the poll **after** Verify sees a succeeded row **with a cursor**. Do not arm in the hour you enable.

```text
# same tunnel + SC_SERVICE_TOKEN as Verify
curl -sS -H "Authorization: Bearer $SC_SERVICE_TOKEN" \
  "$SC_API_BASE/v1/internal/agent/runs?status=succeeded&limit=1"
```

Then page if `items` is empty or `items[0].finished_at` (fallback `started_at`) is older than 36 h.

This is a laptop / `fly proxy 8081:8081` or 6PN cron with the service key. It is **not** a Fly `[http_service.checks]` entry: `/v1/internal/*` is 404 on public `:8080`, `:8081` is unpublished, and Fly HTTP checks cannot send `Authorization: Bearer`. The Agent Machine has no HTTP service.

Other v1 alerts (architecture §Observability; not enabled by this flag flip): API 5xx > 2% / 10 min; xAI error rate > 30% in a run (that run is `failed`); `/v1/ready` failing 5 min; Neon storage or connection exhaustion.

---

## Rollback

The Agent flag is read once in `cli.main`. A secret flip does **not** preempt an in-flight `python -m agent`. `fly deploy` is **not** a rollback while the enable secret still exists (secrets override `[env]`).

To stop new catalog writes:

1. `fly secrets set AGENT_WRITES_ENABLED=false -a space-centre-agent` (or `fly secrets unset` — pinned `[env]` `"false"` remains). This applies on the **next** start only.
2. If a run might be in flight: `fly machine stop <id> -a space-centre-agent`. That is the immediate kill switch.

Reopen `:batch` / unset the API live-writer gate **only if** you want promote unblocked:

```text
fly secrets set AGENT_WRITES_ENABLED=false -a space-centre-api
```

On the API, `false` / unset **opens** `:batch`. `true` is what returns 409 `{ "error": "agent_live" }`. This step is promote-only; it does not stop the Agent.

Wait for the API Machine to restart. Confirm API via `printenv` (`false` / empty). Confirm the Agent secret is gone with `fly secrets list` (name absent after unset), or the next start’s last stdout line `"dry_run": true`. Do not ssh the scheduled Machine.

Summaries are append-only. A bad prompt does not take the public card for `failure*` (never `is_current` without review). A bad **success** summary is the last `is_current` until a later run or a human overwrite — rollback does not un-write it. Neon PITR is `docs/adr/0001-neon.md`.

Re-promote after rollback: `docs/promote.md` §Re-promote. Do not `:batch` while the Agent flag on the API is `true`.

---

## Local (not cutover)

All-routes API on `127.0.0.1:8080`. Unset Agent flag is live — pass `--dry-run` or export `AGENT_WRITES_ENABLED=false` unless you intend to write the local catalog.

```text
# bash
export SC_API_BASE=http://127.0.0.1:8080
export SC_SERVICE_TOKEN=sc_test_…
export AGENT_WRITES_ENABLED=false
python -m agent --limit 5

# PowerShell
$env:SC_API_BASE = "http://127.0.0.1:8080"
$env:SC_SERVICE_TOKEN = "sc_test_…"
$env:AGENT_WRITES_ENABLED = "false"
python -m agent --limit 5
```

`--offline` replays `packages/fixtures/ll2` and implies dry-run writes. No `DATABASE_URL`.

---

## Consequences

- F02 stays the only first catalog load. E05 keeps it fresh. Never the reverse (Decision 21).
- Committed Fly config stays dry-run. A human secret is the enable switch so a merge/deploy cannot surprise-write prod.
- The 36 h check is the liveness signal for a process that is not an HTTP app.
- Prune is coupled to a successful run on purpose: a crashing Agent must not be the only thing standing between `usage_events` growth and a pager, but a healthy daily run is enough for 90-day retention.
