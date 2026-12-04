FROM node:24-bookworm-slim AS engine-dev
WORKDIR /packages/engine
COPY --from=engine package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY --from=engine . .

FROM engine-dev AS engine-build
RUN node node_modules/typescript/bin/tsc -p tsconfig.json && npm prune --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:24-bookworm-slim AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
COPY --from=engine-build /packages/engine /packages/engine
RUN npm ci

FROM dependencies AS build
COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev
COPY --from=engine-build /packages/engine /packages/engine

FROM mysql:8.4 AS mysql-tools
FROM mongo:7.0-jammy AS mongo-tools

FROM postgres:16-bookworm AS runtime
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends mariadb-client && rm -rf /var/lib/apt/lists/*
COPY --from=dependencies /usr/local/bin/node /usr/local/bin/node
COPY --from=mysql-tools /usr/bin/mysqldump /usr/local/bin/mysqldump
COPY --from=mongo-tools /usr/bin/mongodump /usr/local/bin/mongodump
ENTRYPOINT []

FROM node:24-bookworm-slim AS dev-dependencies
WORKDIR /app
COPY package.json package-lock.json ./
COPY --from=engine-dev /packages/engine /packages/engine
RUN npm ci

FROM runtime AS dev
COPY --from=dev-dependencies /app/node_modules ./node_modules
COPY --from=engine-dev /packages/engine /packages/engine
COPY package.json tsconfig.json ./
COPY src ./src
CMD ["sh", "-ec", "node /packages/engine/node_modules/typescript/bin/tsc -p /packages/engine/tsconfig.json && node node_modules/typescript/bin/tsc -p tsconfig.json && exec node dist/server.js"]

FROM runtime AS production
COPY --from=build /packages/engine /packages/engine
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY src/inventory.ts ./src/
COPY src/modules/inventory/sidecar.ts src/modules/inventory/unix-http.ts src/modules/inventory/docker-exec.ts src/modules/inventory/exec-source.ts ./src/modules/inventory/
CMD ["node", "dist/server.js"]
