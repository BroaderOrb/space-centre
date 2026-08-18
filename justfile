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

migrate:
    @echo "migrate: apps/api Drizzle (PR-B02)"

seed:
    @echo "seed: apps/api loads packages/fixtures (PR-B03). Python never opens Postgres."

admin-key:
    @echo "admin-key: bootstrap first admin key (PR-B03)"

# API :8080 + Vite land on Tracks B / D. Postgres is enough for Timeline on fixtures.
dev: postgres

agent-once *args:
    uv run --package space-centre-agent python -m agent {{args}}
