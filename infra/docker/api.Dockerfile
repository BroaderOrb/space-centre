# space-centre-api. Build context is the monorepo root.
#   fly deploy . -c infra/fly/api/fly.toml
# No Postgres in this image. Health and OpenAPI do not need a database.

FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json ./apps/api/
COPY packages/contracts/package.json ./packages/contracts/
RUN pnpm install --frozen-lockfile --filter @space-centre/api...
COPY apps/api ./apps/api
RUN pnpm --filter @space-centre/api build

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
# Committed spec only — Hono does not emit OpenAPI.
ENV OPENAPI_YAML_PATH=/app/packages/contracts/openapi/v1.yaml
ENV VISUAL_SPEC_ASSETS_DIR=/app/packages/visual-spec/assets
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json ./apps/api/
COPY packages/contracts/package.json ./packages/contracts/
RUN pnpm install --frozen-lockfile --filter @space-centre/api... --prod
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY packages/contracts/openapi ./packages/contracts/openapi
COPY packages/contracts/schema ./packages/contracts/schema
COPY packages/visual-spec ./packages/visual-spec
EXPOSE 8080 8081
CMD ["node", "apps/api/dist/index.js"]
