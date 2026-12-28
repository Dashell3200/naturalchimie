# The pages, built then served by nginx. Build from the root: docker build -f client/Dockerfile .
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY common/package.json common/
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --no-audit --no-fund -w client -w common
COPY common common
COPY client client
RUN npm run build

FROM nginxinc/nginx-unprivileged:stable-alpine
# Asks the image for the address of Docker's name server.
ENV NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1 API_URL=http://server:3000 PUBLIC_ORIGIN=http://localhost:8080 TRUSTED_PROXY=127.0.0.1
COPY client/nginx/default.conf.template /etc/nginx/templates/
COPY --from=build /app/client/dist /usr/share/nginx/html
