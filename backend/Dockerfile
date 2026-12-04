FROM node:24-bookworm-slim AS engine-dev
WORKDIR /packages/engine
COPY --from=engine package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY --from=engine . .

FROM engine-dev AS engine-build
RUN node node_modules/typescript/bin/tsc -p tsconfig.json && npm prune --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:24-bookworm-slim AS dependencies
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ openssl && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY --from=engine-build /packages/engine /packages/engine
RUN npm ci --no-audit --no-fund

FROM dependencies AS build
COPY prisma.config.ts tsconfig.json tsconfig.prisma.json ./
COPY prisma ./prisma
COPY scripts ./scripts
COPY src ./src
RUN npm run build && npm prune --omit=dev --ignore-scripts --no-audit --no-fund
COPY --from=engine-build /packages/engine /packages/engine

FROM mysql:8.4 AS mysql-tools
FROM mongo:7.0-jammy AS mongo-tools

FROM postgres:16-bookworm AS runtime
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl mariadb-client && rm -rf /var/lib/apt/lists/*
COPY --from=dependencies /usr/local/bin/node /usr/local/bin/node
COPY --from=mysql-tools /usr/bin/mysql /usr/local/bin/mysql
COPY --from=mysql-tools /usr/bin/mysqldump /usr/local/bin/mysqldump
COPY --from=mongo-tools /usr/bin/mongodump /usr/local/bin/mongodump
ENTRYPOINT []
STOPSIGNAL SIGTERM

FROM node:24-bookworm-slim AS dev-dependencies
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ openssl && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY --from=engine-dev /packages/engine /packages/engine
RUN npm ci --no-audit --no-fund

FROM runtime AS dev
COPY --from=dev-dependencies /app/node_modules ./node_modules
COPY --from=engine-dev /packages/engine /packages/engine
COPY package.json prisma.config.ts tsconfig.json tsconfig.prisma.json ./
COPY prisma ./prisma
COPY scripts ./scripts
COPY src ./src
CMD ["sh", "-ec", "node /packages/engine/node_modules/typescript/bin/tsc -p /packages/engine/tsconfig.json && node node_modules/prisma/build/index.js generate && node node_modules/typescript/bin/tsc -p tsconfig.prisma.json && node scripts/migrate.mjs && node node_modules/typescript/bin/tsc -p tsconfig.json && exec node dist/main.js"]

FROM node:24-bookworm-slim AS frontend
WORKDIR /app
COPY --from=panel_frontend package.json package-lock.json ./
RUN npm ci
COPY --from=panel_frontend app ./app
COPY --from=panel_frontend src ./src
COPY --from=panel_frontend next.config.mjs tsconfig.json ./
ENV NEXT_STANDALONE=1 NEXT_TELEMETRY_DISABLED=1 PANEL_API_ORIGIN=http://127.0.0.1:8787
RUN npm run build

FROM runtime AS production
COPY --from=build /packages/engine /packages/engine
COPY --from=build /app/package.json /app/prisma.config.ts ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/scripts ./scripts
COPY --from=build /app/src/database/location.ts ./src/database/location.ts
COPY --from=build /app/dist ./dist
COPY --from=build /app/generated/dist ./generated/dist
COPY --from=frontend /app/.next/standalone /app-web/
COPY --from=frontend /app/.next/static /app-web/.next/static
EXPOSE 8789
CMD ["sh", "-ec", "node scripts/migrate.mjs && exec node scripts/start-panel.mjs"]
