# syntax=docker/dockerfile:1
# Walph relay: the API plus the built web app, in one image. Build from the repository root:
#   docker build -f apps/api/Dockerfile -t walph-relay .

# The repository's hoisted linker installs the whole workspace (Electron, node-pty) even with --filter: the image uses
# the isolated one, set for every pnpm command so `pnpm run` does not see a layout mismatch and reinstall.
FROM node:24-slim AS base
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    pnpm_config_node_linker=isolated
RUN corepack enable
WORKDIR /app

# Every workspace manifest is needed for `--frozen-lockfile`, even the ones that are not installed (the desktop).
FROM base AS manifests
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
COPY apps/api/package.json apps/api/
COPY apps/desktop/package.json apps/desktop/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
COPY packages/ui/package.json packages/ui/

# packages/shared and packages/ui are consumed through aliases, not as dependencies: they are named explicitly.
FROM manifests AS build
RUN --mount=type=cache,id=walph-pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --store-dir /pnpm/store \
      --filter @walph/api... --filter @walph/web... --filter @walph/ui --filter @walph/shared
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY packages/ui packages/ui
COPY apps/api apps/api
COPY apps/web apps/web
RUN pnpm --filter @walph/api build

FROM build AS web-build
RUN pnpm --filter @walph/web build

FROM manifests AS prod-deps
RUN --mount=type=cache,id=walph-pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod --store-dir /pnpm/store --filter @walph/api \
    && mkdir -p apps/api/node_modules

FROM node:24-slim AS runtime
ENV NODE_ENV=production \
    PORT=8080 \
    DATA_DIR=/data \
    WEB_ROOT=/app/apps/web/dist
WORKDIR /app
RUN mkdir -p /data && chown node:node /data
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=prod-deps /app/apps/api/node_modules ./apps/api/node_modules
# The bundle is an ES module: Node reads `"type": "module"` from this manifest.
COPY apps/api/package.json ./apps/api/
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=web-build /app/apps/web/dist ./apps/web/dist
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/healthz`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "apps/api/dist/main.js"]
