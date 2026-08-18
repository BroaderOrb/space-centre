# F02 — Promote researched catalog through the API

| Field | Value |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-08-18 |
| **PR** | F02 |
| **Depends on** | A06 (promote CLI), B05 (catalog write), F01 (Neon) |
| **Does not wait for** | Track E (Agent live) |
| **Related** | `docs/architecture.md` Key Decisions 10 and 21, §Laptop → cloud writes, §Rollout; `docs/adr/0001-neon.md` |

Cutover of researched `LaunchDraft` JSON onto **empty-or-seeded prod** through `POST /v1/internal/launches:batch`. The API is the only Postgres client. **`AGENT_WRITES_ENABLED` must be `false`.** Then E05 keeps the catalog fresh. This is not a second schema.

---

## Decision

Promotion is HTTP, not a dump.

| Do | Do not |
| --- | --- |
| `researcher promote` → `:batch` (admin) | `pg_dump` laptop → Neon |
| `fly proxy 8081:8081` then export `SC_API_BASE=http://127.0.0.1:8081` | Public `:8080`, `http://space-centre-api.flycast`, or binding `/v1/internal` on the public listener |
| First cutover **before** E05, empty-or-seeded prod only | `:batch` while the Agent is live |
| `--dry-run` first | Skip the diff |
| Resume with `--after-public-id` / `afterPublicId` | A 70-minute single-row loop |
| Pause the Agent Machine and flip the flag before any re-promote | Neon “merge branch” of `research` into `prod` |

`:batch` is create-or-overwrite by `public_id` / external id. **No per-row `If-Match`.** Scope is **`admin`** (600 req/min). A `launches:write` key is **403**. Windows are **100** skeletons. 8–10k rows ≈ **2 minutes**, not 70+.

Python never receives `DATABASE_URL`. Researcher and the laptop talk HTTP only.

---

## Preconditions

1. Neon `prod` has the same Drizzle schema as local (`just migrate` — F01). Rows are **empty** or **`just seed` synthetics only**. No Agent-written catalog.
2. Fly `space-centre-api` is up. `GET /v1/ready` is 200. One Machine (Decision 19).
3. `AGENT_WRITES_ENABLED=false` on that API (unset / `false` / anything other than `true`/`1`). **E05 has not flipped it.**
4. Operator `SC_ADMIN_TOKEN` (admin scope). Names only — value is a Fly secret / local env, never committed.
5. LaunchDraft JSON on the laptop. Omitting the path uses the CLI default `apps/researcher/out/` (resolved from the package, not CWD). v1 promote rejects `featured=true`.

Confirm the flag before the first POST:

```text
fly ssh console -a space-centre-api -C "printenv AGENT_WRITES_ENABLED"
```

Expect empty or `false`. If `true`, stop — this is not an E05 runbook.

Spot-check emptiness on the public tree (no admin key):

```text
# public hostname is fine for reads
curl -sS https://<public-host>/v1/ready
curl -sS "https://<public-host>/v1/timeline/index?class=orbital&includeFeatured=false"
```

`count` should be **0** (empty) or the synthetic seed size (**50** for `launches-50.json`, **400** if `year-400.json` was loaded). Seed `public_id`s are `sc-synth-…` only. A large, Agent-shaped / COSPAR catalog is the wrong target.

---

## Reach `:8081`

A laptop is not on 6PN. Public Anycast `:8080` returns **404** for `/v1/internal/*` (not 401). Flycast `:80` is that same public tree.

```text
fly proxy 8081:8081 -a space-centre-api
```

Leave it running. The CLI reads **exported** process env only (no dotenv). Unexported assignments are not inherited; the CLI then defaults to `http://127.0.0.1:8080` (local all-routes). Use the **same shell** for env and `researcher`:

```text
# bash
export SC_API_BASE=http://127.0.0.1:8081
export SC_ADMIN_TOKEN=<admin key>

# PowerShell
$env:SC_API_BASE = "http://127.0.0.1:8081"
$env:SC_ADMIN_TOKEN = "<admin key>"
```

Org WireGuard to `http://space-centre-api.internal:8081` is acceptable. Do **not** invent `https://api.space-centre.internal`. Do **not** point promote at `http://space-centre-api.flycast`.

Sanity on the tunnel (full app):

```text
curl -sS http://127.0.0.1:8081/v1/health
curl -sS -X POST http://127.0.0.1:8081/v1/internal/launches:batch
```

Health is 200. An unauthenticated `:batch` is **401**, not 404. 404 means the proxy is not on `:8081`.

---

## Dry-run

Diffs local drafts against public `GET /v1/launches`. Does **not** POST. Omit the path so the CLI default (`apps/researcher/out/`) applies — CWD-relative `out/` is the wrong directory from the repo root.

```text
# bash — same exported env as Reach :8081
export SC_API_BASE=http://127.0.0.1:8081
export SC_ADMIN_TOKEN=<admin key>
researcher promote --dry-run
# equivalent: python -m space_centre_researcher promote --dry-run

# PowerShell
$env:SC_API_BASE = "http://127.0.0.1:8081"
$env:SC_ADMIN_TOKEN = "<admin key>"
researcher promote --dry-run
```

Read `create` / `update` / `same` / `remote-only`. `:batch` overwrites **sent** rows only; remote-only ids stay.

Seed ids are `sc-synth-…`. Researched drafts use COSPAR series or `sc-{yyyyMMdd}-{slug}`. Those sets **do not match**. On empty prod, expect `create` and `remote-only=0`. On seeded prod, expect `create` for every draft and `remote-only` = leftover `sc-synth-*` (50 or 400). Do **not** treat seed rows as `update` / `same`. Review unexpected updates before writing.

If the catalog is unread, the CLI still prints a would-POST count and does not write.

---

## `:batch`

```text
# bash
export SC_API_BASE=http://127.0.0.1:8081
export SC_ADMIN_TOKEN=<admin key>
researcher promote

# PowerShell
$env:SC_API_BASE = "http://127.0.0.1:8081"
$env:SC_ADMIN_TOKEN = "<admin key>"
researcher promote
```

The CLI pages drafts in batches of **100**, sends `afterPublicId` when resuming, and prints `nextPromoteCursor` after each window. Admin limiter is **600 req/min**, so the 80–100 POSTs for a full catalog sit well inside one minute of budget (plan ~2 minutes wall).

`:batch` does not use `If-Match`. Stages / sources / summaries that are already on the draft go in this pass. Later enrichment is `PATCH` (with `If-Match`) on the same `public_id` cursor — not a second `:batch` after E05.

---

## Resume

`afterPublicId` is **exclusive**. Only a cursor the API committed is safe.

On a failed or incomplete window the CLI **does not advance**. It prints one of:

```text
resume: researcher promote --after-public-id <cursor>
resume: researcher promote  (retry from the start; do not pass --after-public-id)
```

Replay that command in a shell that still has `SC_API_BASE` / `SC_ADMIN_TOKEN` exported. Do not invent a cursor from the first unwritten `public_id`. Idempotency-Key is `promote-{cursor|start}-{first}-{last}` so a **transport** retry is a replay of a successful window, not a second overwrite of a different window. A stored **409** is different — see below.

---

## `409` `{ "error": "agent_live" }`

`:batch` is forbidden while the live writer is on. The handler returns **409** `{ "error": "agent_live" }` when `AGENT_WRITES_ENABLED=true`. That is a live-writer conflict, **not** a missing scope (wrong scope is still **403** — the gate runs first and is not memoized).

`:batch` is wrapped in `withIdempotency`. Any status in `[200, 500)` except `429` is stored for **24h**, **including** `409` `agent_live`, under the window's `Idempotency-Key` (`promote-{cursor|start}-{first}-{last}`). After the flag is flipped, replaying the same command **replays the stored 409** and does not write.

First cutover must never see this. If it does, stop:

1. Pause the `space-centre-agent` scheduled Machine (do not leave a daily run racing `:batch`).
2. `fly secrets set AGENT_WRITES_ENABLED=false -a space-centre-api` and restart the API Machine.
3. **Unblock the memoized 409** before the same window can write. Either wait out the 24h TTL, or delete the matching `idempotency_keys` row from the **Neon console** (or any `apps/api` process whose `DATABASE_URL` is Neon prod). Python never gets a DSN. `POST /v1/internal/maintenance/prune-usage` only deletes **expired** keys — it will not clear a live 409.

```sql
-- Neon console on prod. Key is promote-{cursor|start}-{first}-{last}.
DELETE FROM idempotency_keys
WHERE key LIKE 'promote-%'
  AND status = 409;
```

4. Re-run `--dry-run`, then `:batch` from the last committed cursor (same exported `SC_API_BASE` / `SC_ADMIN_TOKEN`).
5. Do **not** set the flag back to `true` here. That is E05.

---

## Verify

Still on the tunnel or the public hostname:

```text
curl -sS http://127.0.0.1:8081/v1/ready
curl -sS "http://127.0.0.1:8081/v1/timeline/index?class=orbital&includeFeatured=false"
curl -sS http://127.0.0.1:8081/v1/launches/1957-001
```

Re-run `researcher promote --dry-run` (same exported env). Expect `same` (or `update`) for promoted drafts. Spot-check a few researched `public_id`s (COSPAR series and an `sc-` slug). Merged losers are not part of this cutover.

**Do not treat `count` == promoted orbital as success on a seeded catalog.** Seed `sc-synth-*` remotes stay on the orbital rail (`:batch` does not delete them).

| Target | `GET /v1/timeline/index` `count` |
| --- | --- |
| Empty prod | Promoted orbital drafts only |
| Seeded `launches-50.json` | Promoted orbital + **50** leftover `sc-synth-*` |
| Seeded `year-400.json` | Promoted orbital + **400** leftover `sc-synth-*` |

Dry-run `remote-only` after promote should still list those `sc-synth-*` ids. A matching promoted-only `count` on a seeded target means seed rows disappeared (wrong) or you are looking at a different API.

Leave `AGENT_WRITES_ENABLED=false`. Leave `TIMELINE_DATA_SOURCE=fixtures` until F03. Agent dry-run and E05 are later — [`docs/agent-writes.md`](agent-writes.md). Do not flip the Agent `fly.toml` default.

---

## Re-promote (after E05 only)

Do not `:batch` over a live Agent.

1. Stop the scheduled Agent Machine.
2. Set `AGENT_WRITES_ENABLED=false` and restart `space-centre-api`.
3. If a `:batch` already 409'd under this window's Idempotency-Key, wait the 24h TTL or delete that `idempotency_keys` row (same SQL as above) **before** replaying. Otherwise the stored 409 wins.
4. Dry-run, then `:batch` (resume with `--after-public-id` if needed). Same exported `SC_API_BASE=http://127.0.0.1:8081`.
5. Re-enable writes and the Machine only when the catalog is the intended overwrite (`docs/agent-writes.md`).

Rollback of a bad promote is Neon PITR (`docs/adr/0001-neon.md`), not another dump.

---

## Local (not cutover)

All-routes API on `127.0.0.1:8080`. No proxy. Still export — the CLI does not load `.env`.

```text
# bash
export SC_API_BASE=http://127.0.0.1:8080
export SC_ADMIN_TOKEN=sc_test_…
researcher promote --dry-run
researcher promote

# PowerShell
$env:SC_API_BASE = "http://127.0.0.1:8080"
$env:SC_ADMIN_TOKEN = "sc_test_…"
researcher promote --dry-run
researcher promote
```

Same CLI, same `:batch` contract. Still no `DATABASE_URL` on Python.

---

## Consequences

- F02 can run as soon as A06 + B05 + F01 are on prod and the researched JSON exists. Agent **code** (E01–E04) may already be merged; Agent **writes** wait.
- Empty-or-seeded is the only safe first target. `:batch` will clobber matching `public_id`s without `If-Match`. Seed `sc-synth-*` ids do not match researched drafts and stay on the rail.
- A memoized `409` `agent_live` blocks that window for 24h until TTL or a Neon-console delete. Do not expect a flag flip alone to unblock a replay.
- Operators must not put `DATABASE_URL` on Researcher “for convenience,” and must not promote through the public listener.
