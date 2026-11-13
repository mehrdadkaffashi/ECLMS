# ECLMS Frontend image (multi-stage, Node 22, Nginx 1.27).
# Stage 1: Build
FROM node:22-alpine AS frontend-build

WORKDIR /frontend
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

# Stage 2: Runtime (nginx)
FROM nginx:1.27-alpine

# Security: drop capabilities, non-root, read-only filesystem
RUN apk add --no-cache tzdata \
    && addgroup -g 101 -S nginx \
    && adduser -S -D -H -u 101 -h /var/cache/nginx -s /sbin/nologin -G nginx nginx \
    && mkdir -p /var/cache/nginx/client_temp \
    && chown -R nginx:nginx /var/cache/nginx /var/run /var/log/nginx /usr/share/nginx/html

COPY --from=frontend-build /frontend/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/nginx.conf
COPY tls/ /etc/nginx/tls/

USER nginx

EXPOSE 80 443

HEALTHCHECK --interval=10s --timeout=5s --retries=5 \
  CMD wget --no-check-certificate -q -O /dev/null https://localhost/health || exit 1

CMD ["nginx", "-g", "daemon off;"]
