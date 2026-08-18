# space-centre-api. Build context is the monorepo root.
#   fly deploy . -c infra/fly/api/fly.toml
# SPA is baked with TIMELINE_DATA_SOURCE=api and served at `/`.

FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
COPY packages/contracts/package.json ./packages/contracts/
COPY packages/timeline/package.json ./packages/timeline/
COPY packages/visual-spec/package.json ./packages/visual-spec/
COPY packages/fixtures/package.json ./packages/fixtures/
RUN pnpm install --frozen-lockfile --filter @space-centre/api... --filter @space-centre/web...
COPY apps/api ./apps/api
COPY apps/web ./apps/web
COPY packages/timeline ./packages/timeline
COPY packages/fixtures ./packages/fixtures
COPY packages/visual-spec ./packages/visual-spec
RUN pnpm --filter @space-centre/api build
ENV TIMELINE_DATA_SOURCE=api
RUN pnpm --filter @space-centre/web build

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
# Committed spec only — Hono does not emit OpenAPI.
ENV OPENAPI_YAML_PATH=/app/packages/contracts/openapi/v1.yaml
ENV WEB_DIST=/app/apps/web/dist
ENV VISUAL_ASSETS_DIR=/app/packages/visual-spec/assets
ENV VISUAL_SPEC_GEN_DIR=/app/packages/visual-spec/gen
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json ./apps/api/
COPY packages/contracts/package.json ./packages/contracts/
RUN pnpm install --frozen-lockfile --filter @space-centre/api... --prod
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/apps/web/dist ./apps/web/dist
COPY packages/contracts/openapi ./packages/contracts/openapi
COPY packages/visual-spec/assets ./packages/visual-spec/assets
COPY packages/visual-spec/gen ./packages/visual-spec/gen
EXPOSE 8080 8081
CMD ["node", "apps/api/dist/index.js"]
