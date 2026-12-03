# ==============================================================================
# Stage 1: Builder (compile native addons + build frontend & server bundle)
# ==============================================================================
FROM node:20-alpine AS builder

# Install build dependencies required by node-gyp for native addons (better-sqlite3)
RUN apk add --no-cache \
    build-base \
    python3 \
    py3-setuptools

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

RUN npm run build && npm prune --omit=dev

# ==============================================================================
# Stage 2: Minimal Production Runtime (~250-300 MB)
# ==============================================================================
FROM node:20-alpine AS runtime

# Install ONLY minimal runtime packages actually invoked by the app:
# - iputils-ping : unprivileged ICMP ping (SOCK_DGRAM) for non-root UID 1000
# - su-exec      : lightweight root -> node (UID 1000) privilege drop
# - ssmtp        : optional /usr/sbin/sendmail binary for EMAIL_TRANSPORT=sendmail (~60 KB)
RUN apk add --no-cache \
    iputils-ping \
    su-exec \
    ssmtp

WORKDIR /app

# Copy only built artifacts, pruned production node_modules, and minimal runtime assets
COPY --from=builder --chown=node:node /app/package.json ./
COPY --from=builder --chown=node:node /app/dist ./dist
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/docs ./docs
COPY --from=builder --chown=node:node /app/README*.md ./
COPY --from=builder --chown=node:node /app/ignore_rules.json ./
COPY --from=builder --chown=node:node /app/data ./data

COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh \
    && mkdir -p /app/data /app/logs \
    && chown -R node:node /app/data /app/logs

EXPOSE 3000

ENV NODE_ENV=production
ENV PORT=3000

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "dist/server.cjs"]
