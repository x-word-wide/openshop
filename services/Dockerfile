# Hosted OpenShop MCP connector (HTTP transport).
#
#   docker build -f services/Dockerfile -t openshop-mcp services
#   docker run -p 3011:3011 -e OPENSHOP_AGENT_TOKEN=... openshop-mcp
#
# The server holds no keys and sends no transactions. Put it behind TLS (a reverse proxy
# or your platform's ingress) before pointing a remote AI client at it.
FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

COPY chat ./chat
COPY mcp ./mcp

ENV MCP_HOST=0.0.0.0 \
    MCP_PORT=3011

EXPOSE 3011
USER node

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s \
  CMD wget -qO- http://127.0.0.1:3011/healthz || exit 1

CMD ["node", "mcp/http.mjs"]
