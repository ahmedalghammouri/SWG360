# ============================================================
# SWG360 Web (Next.js standalone)
# Build context: the repository root, so the workspace lockfile
# (pnpm-lock.yaml) pins every dependency version.
#   docker build -f apps/web/Dockerfile .
# ============================================================

FROM node:20-alpine AS base
RUN apk add --no-cache libc6-compat
RUN npm install -g pnpm@9
WORKDIR /repo

FROM base AS builder
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
COPY packages/types/package.json packages/types/
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter @swg360/web --store-dir=/pnpm/store
COPY apps/web apps/web
WORKDIR /repo/apps/web
# The browser calls the same origin; the Next server forwards /api and /socket.io here.
# Rewrites are fixed at build time, so the target is a build argument.
ARG API_PROXY_TARGET=http://api:3001
ENV API_PROXY_TARGET=$API_PROXY_TARGET \
    NEXT_TELEMETRY_DISABLED=1 \
    NEXT_TRACE_ROOT=/repo
RUN pnpm build

FROM node:20-alpine AS production
RUN apk add --no-cache dumb-init tzdata
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=4000 HOSTNAME=0.0.0.0
RUN addgroup --system --gid 1001 nodejs && adduser --system --uid 1001 nextjs
WORKDIR /app
# Standalone output traced from the repository root: server at apps/web/server.js
COPY --from=builder --chown=nextjs:nodejs /repo/apps/web/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder --chown=nextjs:nodejs /repo/apps/web/public ./apps/web/public
USER nextjs
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 \
  CMD node -e "require('http').get('http://localhost:4000/login', (r) => process.exit(r.statusCode < 500 ? 0 : 1)).on('error', () => process.exit(1))"
CMD ["dumb-init", "node", "apps/web/server.js"]
