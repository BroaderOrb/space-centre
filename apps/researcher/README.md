# researcher

Python CLI. Gather launches from Sputnik onward, summarise outcomes, index primary sources, own Agent prompts.

Writes JSON or `POST`s to the API. **Never opens Postgres.**

Historical backfill is Researcher-only (one LL2 quota). Promotion to prod is `:batch` via `fly proxy 8081:8081`.
