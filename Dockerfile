# 中継サーバー。使い方は docs/tools.md の「スマホやほかのPCから開く」
FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY lib ./lib
COPY viewer ./viewer
RUN mkdir /cache && chown node:node /cache
USER node
ENV PORT=3000 SOURCES=/data
EXPOSE 3000
# SRP_RELAY_KEY（合言葉、12文字以上）を渡さないと起動しない。SOURCES はフォルダーかURLを空白で区切る
CMD ["sh", "-c", "exec node lib/node/relay.mjs --listen=0.0.0.0:$PORT --cache-dir=/cache $OPTIONS $SOURCES"]
