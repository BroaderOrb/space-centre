# @space-centre/contracts

Shared JSON Schema + generated types. Source of truth for every track.

- `schema/` — draft 2020-12 entity types (snake_case). OpenAPI `/v1` lands in PR-003.
- `gen/ts` and `gen/python` — committed generated types
- `scripts/generate.mjs` — regenerate `gen/`
- `scripts/check-gen` — fail if `gen/` is stale (CI calls this)

```text
pnpm --filter @space-centre/contracts generate
pnpm --filter @space-centre/contracts check-gen
```

Python never opens Postgres. Writer clients use the generated types and `POST /v1/internal/*`.
