# syntax=docker/dockerfile:1.7
FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS build
WORKDIR /sim
COPY package.json package-lock.json ./
RUN npm ci --no-fund --no-audit
COPY . .
RUN npm run build && npm prune --omit=dev --no-fund --no-audit

FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f
WORKDIR /sim
COPY --from=build /sim/dist ./dist
COPY --from=build /sim/node_modules/ws ./node_modules/ws
COPY LICENSE package.json ./
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787
USER node
EXPOSE 8787
HEALTHCHECK --interval=15s --timeout=4s --start-period=4s --retries=4 CMD wget -q -O /dev/null http://127.0.0.1:8787/soarfpv/healthz || exit 1
CMD ["node", "dist/server.mjs"]
