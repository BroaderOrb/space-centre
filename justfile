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

migrate:
    @echo "migrate: apps/api Drizzle (PR-B02)"

seed:
    @echo "seed: apps/api loads packages/fixtures (PR-B03). Python never opens Postgres."

admin-key:
    @echo "admin-key: bootstrap first admin key (PR-B03)"

# API :8080 + Vite land on Tracks B / D. Postgres is enough for Timeline on fixtures.
dev: postgres

# Fixture-mode site shell. No API required. Proxies /v1 /assets /openapi.json /docs → :8080.
web:
    pnpm --filter @space-centre/web dev

agent-once:
    @echo "agent-once: python -m agent (PR-E01+)"
