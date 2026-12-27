FROM node:24-alpine AS manifests
WORKDIR /app
COPY package*.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY web/package.json web/
COPY e2e/package.json e2e/

FROM manifests AS web
RUN npm ci --workspace web --include-workspace-root=false
COPY tsconfig.base.json ./
COPY shared shared
COPY web web
RUN npm run build

FROM manifests AS server-modules
RUN npm ci --omit=dev --workspace server --include-workspace-root=false

FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=server-modules /app/node_modules node_modules
COPY package.json ./
COPY shared shared
COPY server server
COPY --from=web /app/web/dist web/dist
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=15s --start-interval=1s \
  CMD wget -qO /dev/null "http://localhost:${PORT:-3000}/api/health" || exit 1
CMD ["node", "server/src/index.ts"]
