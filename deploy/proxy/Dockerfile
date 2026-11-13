FROM node:22-alpine AS frontend-build

WORKDIR /frontend
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:1.27-alpine
RUN apk add --no-cache openssl
COPY --from=frontend-build /frontend/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/nginx.conf

# Entrypoint script checks for TLS certificates before booting Nginx
RUN echo $'#!/bin/sh\n\
if [ ! -s /etc/nginx/tls/eclms.localhost.crt ] || [ ! -s /etc/nginx/tls/eclms.localhost.key ]; then\n\
  echo "[ECLMS ERROR] TLS certificate or key missing in /etc/nginx/tls/"\n\
  echo "Run powershell ./scripts/tls/gen-certs.ps1 or mount valid TLS certificates to /etc/nginx/tls/"\n\
  exit 1\n\
fi\n\
if ! openssl x509 -in /etc/nginx/tls/eclms.localhost.crt -noout || ! openssl pkey -in /etc/nginx/tls/eclms.localhost.key -noout; then\n\
  echo "[ECLMS ERROR] TLS files are not valid PEM certificate/key material."\n\
  exit 1\n\
fi\n\
exec nginx -g "daemon off;"' > /docker-entrypoint.d/99-check-tls.sh && chmod +x /docker-entrypoint.d/99-check-tls.sh
