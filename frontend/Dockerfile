FROM node:24-bookworm-slim AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM dependencies AS dev
COPY . ./
ENV NEXT_TELEMETRY_DISABLED=1
ENV PANEL_API_ORIGIN=http://panel:8787
CMD ["node", "node_modules/next/dist/bin/next", "dev", "--hostname", "0.0.0.0", "--port", "8789"]

FROM dependencies AS build
COPY . ./
ENV PANEL_API_ORIGIN=http://panel:8787
ENV NEXT_TELEMETRY_DISABLED=1
ENV NEXT_STANDALONE=1
RUN npm run build

FROM node:24-bookworm-slim
WORKDIR /app
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
ENV HOSTNAME=0.0.0.0
ENV PORT=8787
ENV NEXT_TELEMETRY_DISABLED=1
CMD ["node", "server.js"]
