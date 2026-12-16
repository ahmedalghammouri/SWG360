# ============================================================
# SWG360 API
# Build context: the repository root, so the workspace lockfile
# (pnpm-lock.yaml) pins every dependency version.
#   docker build -f apps/api/Dockerfile .
# ============================================================

FROM node:20-alpine AS base
RUN apk add --no-cache libc6-compat openssl
RUN npm install -g pnpm@9
WORKDIR /repo

# Install (cached on the manifests only), generate Prisma, compile
FROM base AS builder
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
COPY packages/types/package.json packages/types/
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter @swg360/api --store-dir=/pnpm/store
COPY apps/api apps/api
WORKDIR /repo/apps/api
# Retry: the Prisma engine download is occasionally flaky.
RUN for i in 1 2 3 4 5; do pnpm exec prisma generate && break || { echo "prisma generate failed ($i/5), retrying"; sleep 8; }; done
RUN pnpm build

# Runtime
FROM node:20-alpine AS production
# dumb-init: PID 1 signals | openssl: Prisma query engine | tzdata: TZ=Asia/Riyadh works
RUN apk add --no-cache dumb-init openssl tzdata
ENV NODE_ENV=production
RUN addgroup --system --gid 1001 nodejs && adduser --system --uid 1001 nestjs
# Workspace layout is kept as built: apps/api/node_modules links into /repo/node_modules.
COPY --from=builder --chown=nestjs:nodejs /repo/node_modules /repo/node_modules
COPY --from=builder --chown=nestjs:nodejs /repo/apps/api /repo/apps/api
WORKDIR /repo/apps/api
# Upload root owned by the runtime user, so a fresh named volume inherits it.
RUN mkdir -p logs uploads && chown nestjs:nodejs logs uploads
USER nestjs
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --retries=3 \
  CMD node -e "require('http').get('http://localhost:3001/health', (r) => process.exit(r.statusCode === 200 ? 0 : 1)).on('error', () => process.exit(1))"
# Applies the schema, loads the demo plant on an empty database (SEED_DEMO=true), starts the API.
CMD ["sh", "./docker-entrypoint.sh"]
