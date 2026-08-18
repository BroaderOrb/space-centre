# researcher

Python CLI. Gather launches from Sputnik onward, summarise outcomes, index primary sources, own Agent prompts.

Writes JSON or `POST`s to the API. **Never opens Postgres.**

Historical backfill is Researcher-only (one LL2 quota). Promotion to prod is `:batch` via `fly proxy 8081:8081`.

## Promote

Pushes `LaunchDraft` JSON to `POST /v1/internal/launches:batch` (admin). Batches of 100. Resume with `--after-public-id` / `afterPublicId`.

```text
# Local all-routes API
SC_API_BASE=http://127.0.0.1:8080
SC_ADMIN_TOKEN=sc_test_…

python -m space_centre_researcher promote --dry-run out/
python -m space_centre_researcher promote out/

# Laptop → cloud (do not hit the public :8080 listener)
fly proxy 8081:8081
SC_API_BASE=http://127.0.0.1:8081
python -m space_centre_researcher promote --after-public-id 1957-001 out/
```

`--dry-run` diffs local drafts against `GET /v1/launches` and does not POST. `:batch` is cutover-only overwrite; **409** `agent_live` means pause the Agent and flip `AGENT_WRITES_ENABLED` before re-promote.

Env: `SC_API_BASE` (default `http://127.0.0.1:8080`), `SC_ADMIN_TOKEN`. No `DATABASE_URL`.
