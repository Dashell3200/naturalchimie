# The pages, built then served by nginx. Build from the root: docker build -f source/client/Dockerfile .
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY source/common/package.json source/common/
COPY source/server/package.json source/server/
COPY source/client/package.json source/client/
RUN npm ci --no-audit --no-fund -w source/client -w source/common
COPY source/common source/common
COPY source/client source/client
RUN npm run build

FROM nginxinc/nginx-unprivileged:stable-alpine
# Asks the image for the address of Docker's name server.
ENV NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1 API_URL=http://server:3001 PUBLIC_ORIGIN=http://localhost:3000 TRUSTED_PROXY=127.0.0.1
COPY source/client/nginx/default.conf.template /etc/nginx/templates/
COPY --from=build /app/source/client/dist /usr/share/nginx/html
