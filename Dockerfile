# syntax=docker/dockerfile:1
# CampusFlow — image produksi (multi-stage). Container selalu NODE_ENV=production.

# ---- deps: semua dependency (termasuk dev) untuk build ----
FROM node:24-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# ---- build: kompilasi TypeScript lalu buang dev dependency ----
FROM deps AS build
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

# ---- runtime ----
FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node drizzle ./drizzle
COPY --chown=node:node public ./public
COPY --chown=node:node package.json ./package.json
USER node
EXPOSE 3000
# Migrasi dulu, lalu server (exec agar sinyal SIGTERM diterima langsung oleh node).
CMD ["sh", "-c", "node dist/db/migrate.js && exec node dist/server.js"]
