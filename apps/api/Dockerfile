# syntax=docker/dockerfile:1.7-labs
#
# Imagen de producción de la API (NestJS + Prisma 7), para Cloud Run. Se
# construye desde la raíz del monorepo:
#
#   docker build -f apps/api/Dockerfile -t dental-api .
#
# Ningún secreto entra a la imagen: DATABASE_URL y JWT_SECRET llegan de Secret
# Manager como variables al ejecutar. Las migraciones no corren aquí: las corre
# el workflow de despliegue con el rol dueño, antes de desplegar.

ARG NODE_IMAGE=node:22.23.4-alpine3.24

FROM ${NODE_IMAGE} AS base
ENV COREPACK_HOME=/corepack \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    CI=true
RUN corepack enable
WORKDIR /repo

# ---------- Build: dependencias, paquete compartido y API ----------
FROM base AS build
# Primero los manifiestos: la capa de dependencias se reutiliza mientras no
# cambie el lockfile.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY packages/shared/package.json packages/shared/
RUN --mount=type=cache,id=dental-pnpm,target=/pnpm-store \
    pnpm install --frozen-lockfile --store-dir /pnpm-store --filter @dental/api...
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @dental/shared build && pnpm --filter @dental/api build

# ---------- Deploy: copia autónoma con solo dependencias de producción ----------
FROM build AS deploy
RUN --mount=type=cache,id=dental-pnpm,target=/pnpm-store \
    pnpm --filter @dental/api deploy --prod --legacy --store-dir /pnpm-store /out

# ---------- Runtime ----------
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deploy --chown=node:node /out/package.json ./package.json
# @prisma/client enlaza el CLI de Prisma como peer opcional con todo su árbol
# (Studio, PGlite, TypeScript, React): unos 200 MB que la API nunca carga. El
# cliente generado solo usa @prisma/client/runtime y el adaptador pg.
COPY --from=deploy --chown=node:node \
  --exclude=.pnpm/prisma@* \
  --exclude=.pnpm/@prisma+studio-core@* \
  --exclude=.pnpm/@prisma+engines@* \
  --exclude=.pnpm/@prisma+dev@* \
  --exclude=.pnpm/@prisma+config@* \
  --exclude=.pnpm/effect@* \
  --exclude=.pnpm/typescript@* \
  --exclude=.pnpm/@electric-sql+pglite@* \
  --exclude=.pnpm/react-dom@* \
  /out/node_modules ./node_modules
COPY --from=deploy --chown=node:node /out/dist ./dist
USER node
# Cloud Run asigna PORT (8080); la API escucha en 0.0.0.0 cuando lo recibe.
ENV PORT=8080
EXPOSE 8080
CMD ["node", "--import", "./dist/instrumentation.js", "dist/main.js"]
