# The API. Build from the root: docker build -f server/Dockerfile .
FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0
COPY package.json package-lock.json ./
COPY common/package.json common/
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --omit=dev --no-audit --no-fund -w server -w common
COPY common common
COPY server server
# The names of the statistics, for the four languages Eternaltwin knows.
COPY client/translation client/translation
USER node
EXPOSE 3001
CMD ["node", "server/src/main.ts"]
