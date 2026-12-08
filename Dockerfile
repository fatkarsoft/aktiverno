# syntax=docker/dockerfile:1
# Production image for the Aktiverno web application and worker (SPR-001-T008, docs/DEPLOYMENT.md §2).
# Multi-stage: dependencies → build (Next.js standalone) → small runtime running as a non-root user.

FROM node:24-alpine AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile

FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Prisma needs a syntactically valid URL to generate the client; nothing connects at build time.
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build
RUN pnpm db:generate && pnpm exec next build && node scripts/build-worker.mjs

FROM node:24-alpine AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /app
RUN addgroup -S -g 1001 app && adduser -S -u 1001 -G app app
COPY --from=build --chown=app:app /app/.next/standalone ./
COPY --from=build --chown=app:app /app/.next/static ./.next/static
# Background worker (ADR-0006): same image, `node worker.mjs`; uses the packages traced into the standalone node_modules.
COPY --from=build --chown=app:app /app/dist/worker.mjs ./worker.mjs
# Platform admin bootstrap (ADR-0012): `docker compose run --rm web node create-platform-admin.mjs --email … --name …`
COPY --from=build --chown=app:app /app/dist/create-platform-admin.mjs ./create-platform-admin.mjs
USER app
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Next.js handles SIGTERM (docker stop): runs its cleanup, then exits with code 143 by design (checked in CI).
CMD ["node", "server.js"]
