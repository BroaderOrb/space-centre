# @space-centre/contracts

Shared JSON Schema + OpenAPI `/v1`. Source of truth for every track.

- `schema/` — launch, vehicle, source, summary, visual binding
- `openapi/v1.yaml` — canonical HTTP contract (the API serves this file)
- `gen/ts` and `gen/python` — committed generated types

Python never opens Postgres. Writer clients use the generated types and `POST /v1/internal/*`.
