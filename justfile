# Space Centre command surface.
# Week 0: just dev starts Compose Postgres. Later PRs wire API + Vite into dev.

postgres:
    docker compose up -d postgres

postgres-down:
    docker compose down

# Placeholders — implemented on Tracks B / D.
generate:
    pnpm --filter @space-centre/contracts generate

check-gen:
    pnpm --filter @space-centre/contracts check-gen

# Drizzle SQL in apps/api. Python never runs this.
migrate:
    pnpm --filter @space-centre/api migrate

# Drizzle reads packages/fixtures/synthetic (and historical if present).
# Python never opens Postgres.
seed:
    pnpm --filter @space-centre/api seed

# Prints the raw key once; stores HMAC-SHA256(API_KEY_HASH_PEPPER, raw).
# --silent: stdout is only the secret (no pnpm script banner).
admin-key *args:
    pnpm --filter @space-centre/api --silent admin-key {{args}}

# All-routes Hono on 127.0.0.1:8080. No Postgres required for health/openapi.
api:
    pnpm --filter @space-centre/api dev

# API :8080 + Vite land on Tracks B / D. Postgres is enough for Timeline on fixtures.
dev: postgres

agent-once:
    @echo "agent-once: python -m agent (PR-E01+)"
