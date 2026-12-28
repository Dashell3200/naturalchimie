# The API. Build from the root: docker build -f source/server/Dockerfile .
FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0
COPY package.json package-lock.json ./
COPY source/common/package.json source/common/
COPY source/server/package.json source/server/
COPY source/client/package.json source/client/
RUN npm ci --omit=dev --no-audit --no-fund -w source/server -w source/common
COPY source/common source/common
COPY source/server source/server
# The names of the statistics, for the four languages Eternaltwin knows.
COPY source/client/translation source/client/translation
USER node
EXPOSE 3001
CMD ["node", "source/server/src/main.ts"]
