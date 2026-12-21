FROM node:22-alpine

WORKDIR /app

# Install production dependencies first (leverages Docker layer cache)
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Copy application source
COPY --chown=node:node . .

ENV NODE_ENV=production
ENV PORT=3000

# Run as non-root user for container security
USER node

EXPOSE 3000

# Built-in health check matching GET /api/health in server.js
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server.js"]
