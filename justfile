# Space Centre command surface.
# Week 0: Postgres only. Later PRs wire generate / migrate / seed / dev.

postgres:
    docker compose up -d postgres

postgres-down:
    docker compose down

# Placeholders — implemented on Tracks B / D.
generate:
    @echo "generate: packages/contracts + visual-spec codegen (PR-002 / PR-004)"

migrate:
    @echo "migrate: apps/api Drizzle (PR-B02)"

seed:
    @echo "seed: apps/api loads packages/fixtures (PR-B03). Python never opens Postgres."

admin-key:
    @echo "admin-key: bootstrap first admin key (PR-B03)"

dev:
    @echo "dev: Compose Postgres + API :8080 + Vite (PR-B01 / PR-D05)"

agent-once:
    @echo "agent-once: python -m agent (PR-E01+)"
