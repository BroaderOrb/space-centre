# Space Centre command surface.
# Week 0: just dev starts Compose Postgres. Later PRs wire API + Vite into dev.

postgres:
    docker compose up -d postgres

postgres-down:
    docker compose down

# Placeholders — implemented on Tracks B / D.
generate:
    pnpm --filter @space-centre/contracts generate
    pnpm --filter @space-centre/visual-spec generate

check-gen:
    pnpm --filter @space-centre/contracts check-gen
    pnpm --filter @space-centre/visual-spec check-gen

# Drizzle SQL in apps/api. Python never runs this.
migrate:
    pnpm --filter @space-centre/api migrate

seed:
    @echo "seed: apps/api loads packages/fixtures (PR-B03). Python never opens Postgres."

admin-key:
    @echo "admin-key: bootstrap first admin key (PR-B03)"

# All-routes Hono on 127.0.0.1:8080. No Postgres required for health/openapi.
api:
    pnpm --filter @space-centre/api dev

# API :8080 + Vite land on Tracks B / D. Postgres is enough for Timeline on fixtures.
dev: postgres

# Fixture-mode site shell. No API required. Proxies /v1 /assets /openapi.json /docs → :8080.
web:
    pnpm --filter @space-centre/web dev

# Live catalog against local :8080. Greyed future rows come from LL2 via the Agent.
web-api:
    TIMELINE_DATA_SOURCE=api pnpm --filter @space-centre/web dev

agent-once:
    @echo "agent-once: python -m agent (PR-E01+)"
