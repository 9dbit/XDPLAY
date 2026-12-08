FROM node:24-alpine
LABEL org.opencontainers.image.title="XDPLAY Reference Wallet"
LABEL org.opencontainers.image.vendor="XDPLAY"
WORKDIR /app
COPY reference-wallet/package.json reference-wallet/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY provider-dashboard/sdk/operator-client.mjs /provider-dashboard/sdk/operator-client.mjs
COPY reference-wallet/wetube-coins.mjs reference-wallet/game-zone.mjs reference-wallet/game-zone-finance.mjs reference-wallet/operator-reconcile.mjs reference-wallet/operator-credentials.mjs reference-wallet/operator-adapter.mjs reference-wallet/package.json reference-wallet/server.mjs reference-wallet/wallet.mjs reference-wallet/durable-writes.mjs reference-wallet/native-volume.mjs ./
ENV NODE_ENV=production PORT=8080
EXPOSE 8080
CMD ["node", "server.mjs"]
