# Multi-stage production build for Twiggy + Genie
# Serves Genie React SPA (/), Commerce REST API (/api/*), and MCP Streamable HTTP (/mcp)
FROM node:24-alpine AS builder
WORKDIR /app

# 1. Build MCP Server
COPY mcp-server/package*.json ./mcp-server/
RUN npm ci --prefix mcp-server
COPY mcp-server/ ./mcp-server/
RUN npm run build --prefix mcp-server

# 2. Build Commerce Backend + Genie Agent
COPY backend/package*.json ./backend/
RUN npm ci --prefix backend
COPY backend/ ./backend/
RUN npm run build --prefix backend

# 3. Build Genie Frontend SPA
COPY genie-frontend/package*.json ./genie-frontend/
RUN npm ci --prefix genie-frontend
COPY genie-frontend/ ./genie-frontend/
RUN npm run build --prefix genie-frontend

# 4. Production Runtime Image
FROM node:24-alpine AS runtime
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=4000
ENV DB_PATH=/data/twiggy.db
ENV DATASET_DIR=/app/dataset/twiggy_genie_v1
ENV FRONTEND_DIST_DIR=/app/genie-frontend/dist

COPY --from=builder /app/mcp-server/package*.json ./mcp-server/
COPY --from=builder /app/mcp-server/dist ./mcp-server/dist
COPY --from=builder /app/mcp-server/node_modules ./mcp-server/node_modules

COPY --from=builder /app/backend/package*.json ./backend/
COPY --from=builder /app/backend/dist ./backend/dist
COPY --from=builder /app/backend/src/db/schema.sql ./backend/src/db/schema.sql
COPY --from=builder /app/backend/node_modules ./backend/node_modules

COPY --from=builder /app/genie-frontend/dist ./genie-frontend/dist
COPY dataset/twiggy_genie_v1 ./dataset/twiggy_genie_v1

RUN mkdir -p /data
VOLUME ["/data"]

EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4000/api/health || exit 1

CMD ["node", "backend/dist/index.js"]
