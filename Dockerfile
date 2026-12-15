# syntax=docker/dockerfile:1

ARG NODE_VERSION=26

# ---- base: shared settings ------------------------------------------------
FROM node:${NODE_VERSION}-alpine AS base
WORKDIR /app
ENV NODE_ENV=production

# ---- deps: production dependencies only, from the lockfile ------------------
FROM base AS deps
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci --omit=dev --ignore-scripts --no-audit --no-fund

# ---- runtime: minimal, non-root image ------------------------------------
FROM base AS runtime

ARG VERSION=dev
ARG REVISION=unknown
LABEL org.opencontainers.image.title="pro-node-docker" \
      org.opencontainers.image.description="Production-ready containerized Node.js REST API" \
      org.opencontainers.image.source="https://github.com/cloudproclasses/pro-node-docker" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.revision="${REVISION}"

# tini runs as PID 1: forwards signals to Node and reaps zombie processes.
# The package managers are not needed at runtime, so remove them to shrink the attack surface.
RUN apk add --no-cache tini \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn* \
           /usr/local/bin/yarn /usr/local/bin/yarnpkg

# Files stay owned by root and are read-only for the app user.
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY migrations ./migrations

ENV HOST=0.0.0.0 \
    PORT=3000
EXPOSE 3000

USER node

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["node", "src/healthcheck.js"]

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "src/server.js"]
