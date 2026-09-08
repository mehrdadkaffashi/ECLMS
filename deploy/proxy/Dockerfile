FROM node:22-alpine AS frontend-build

WORKDIR /frontend
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:1.27-alpine
COPY --from=frontend-build /frontend/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/nginx.conf
# TLS files are supplied by the compose volume at runtime. Keeping them out
# of the image build also allows the proxy image to build from the frontend
# context, where no `tls/` directory is expected.
