# syntax=docker/dockerfile:1.7
#
# Imagen de producción de la web (Next.js 16, salida standalone), para Cloud
# Run. Se construye desde la raíz del monorepo:
#
#   docker build -f apps/web/Dockerfile -t dental-web .
#
# La web no guarda secretos. API_URL llega como variable al ejecutar y la lee
# proxy.ts en cada petición: la misma imagen sirve para preview y producción.

ARG NODE_IMAGE=node:22.23.4-alpine3.24

FROM ${NODE_IMAGE} AS base
ENV COREPACK_HOME=/corepack \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    CI=true \
    NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /repo

FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
COPY packages/ui/package.json packages/ui/
COPY packages/odontogram/package.json packages/odontogram/
RUN --mount=type=cache,id=dental-pnpm,target=/pnpm-store \
    pnpm install --frozen-lockfile --store-dir /pnpm-store --filter @dental/web...
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY packages/ui packages/ui
COPY packages/odontogram packages/odontogram
COPY apps/web apps/web
ENV BUILD_STANDALONE=1
RUN pnpm --filter @dental/shared build && pnpm --filter @dental/web build

# ---------- Runtime: server.js de Next con los archivos trazados ----------
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=8080
WORKDIR /app
# La salida standalone replica la estructura del monorepo (apps/web/server.js).
# Ni los estáticos ni public/ vienen incluidos: se copian al lado.
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /repo/apps/web/public ./apps/web/public
USER node
EXPOSE 8080
CMD ["node", "apps/web/server.js"]
