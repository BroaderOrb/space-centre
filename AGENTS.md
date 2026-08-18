# Space Centre

Space Centre is a rich website. The centrepiece is a large horizontal window of every space launch, shown as the rocket that flew, with a prompted takeoff animation of its stages, payload, and return booster when applicable.

## Conventions

- Stay in this project unless the user asks otherwise.
- This AGENTS.md is the source of project conventions.
- Prefer small, focused files. Don't invent extra product scope.
- Keep secrets out of the repo.
- Architecture in `docs/architecture.md` is the source of system decisions. Do not fork a second launch schema.

## Ownership

| Path | Owner | Must not depend on |
| --- | --- | --- |
| `packages/contracts` | API + Researcher (dual-review schema PRs) | apps |
| `packages/visual-spec` | Design authors, Timeline reviews types | API runtime |
| `packages/prompts` | Researcher | Agent runtime |
| `packages/fixtures` | Timeline + Researcher | live network |
| `apps/researcher` | Researcher | Timeline, PixiJS, Postgres |
| `apps/agent` | Agent | Researcher adapters, Postgres |
| `apps/api` | API | xAI, PixiJS, Researcher |
| `packages/timeline` | Timeline | Researcher, Agent |
| `apps/web` | Web | Researcher, Agent |
| `design/` | Designer | production runtime |

## Hard rules

- Python never opens Postgres. Seed and migrations live in `apps/api` (Drizzle).
- The Agent writes only through the internal API. No `DATABASE_URL` on the Agent.
- Prompts are versioned files in `packages/prompts`. The Agent loads them; it does not edit them.
- Committed `packages/contracts/openapi/v1.yaml` is the only OpenAPI source of truth.
- Timeline develops against `packages/fixtures/synthetic` until the API is ready.
- No social features, website accounts, payments, or 3D in v1.

## Origin

Created from Grok Console. Use the architecture doc as the product brief when scaffolding or making decisions.
