# syntax=docker/dockerfile:1

# ---- build: compile TypeScript, then strip dev dependencies -----------------
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY nest-cli.json tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

# ---- runtime: slim image, non-root, production dependencies only ------------
FROM node:24-slim AS runtime
# ERROR_LOG_DIR is absolute so the error log lands in the /app/logs volume
# whatever the working directory.
ENV NODE_ENV=production \
    PORT=3000 \
    ERROR_LOG_DIR=/app/logs
WORKDIR /app
COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
# Created here and owned by node, so a new named volume mounted on it is
# writable by the non-root user.
RUN mkdir -p /app/logs && chown node:node /app/logs
USER node
EXPOSE 3000
VOLUME ["/app/logs"]

# /health answers 503 only when Telegram rejects the bot token; degraded is
# still 200, so a Telegram outage does not mark the container unhealthy.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "--enable-source-maps", "dist/main.js"]
