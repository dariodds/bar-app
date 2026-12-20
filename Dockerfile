# Expected layout:  web/ (Vite + React)   server/ (Node + Prisma, prisma/schema.prisma inside server/)
# Debian-based slim image (not alpine) because of Prisma's engine / OpenSSL.
# Pin the exact tag you tested, and use the same one on both Macs.
ARG NODE_IMAGE=node:22-bookworm-slim

# ---------- 1. Build the React front end ----------
FROM ${NODE_IMAGE} AS web-build
WORKDIR /web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build            # outputs /web/dist

# ---------- 2. Build the server ----------
FROM ${NODE_IMAGE} AS server-build
RUN apt-get update && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /server
COPY server/package*.json ./
RUN npm ci
COPY server/ ./
RUN npx prisma generate && npm run build     # outputs /server/dist

# ---------- 3. Runtime ----------
FROM ${NODE_IMAGE} AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production \
    TZ=Europe/Brussels \
    WEB_DIR=/app/public
WORKDIR /app

# "prisma" (CLI) must be in "dependencies" of server/package.json so migrate deploy works here.
COPY server/package*.json ./
RUN npm ci --omit=dev
COPY server/prisma ./prisma
# If you use Prisma 7, also copy prisma.config.ts - follow the docs for your major version.
RUN npx prisma generate

COPY --from=server-build /server/dist ./dist
COPY --from=web-build /web/dist ./public

RUN chown -R node:node /app
USER node
EXPOSE 3000

# Apply migrations, then start. "exec" lets Node receive stop signals properly.
CMD ["sh", "-c", "npx prisma migrate deploy && exec node dist/index.js"]
