# Hosted OpenShop MCP connector (HTTP transport).
#
#   docker build -f services/Dockerfile -t openshop-mcp services
#   docker run -p 3011:3011 -e OPENSHOP_AGENT_TOKEN=... openshop-mcp
#
# The server holds no keys and sends no transactions. Put it behind TLS (a reverse proxy
# or your platform's ingress) before pointing a remote AI client at it.
FROM node:24-alpine

WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

COPY chat ./chat
COPY mcp ./mcp
COPY opencode ./opencode

ENV MCP_HOST=0.0.0.0 \
    MCP_PORT=3011

EXPOSE 3011
USER node


CMD ["node", "opencode/run.mjs"]
