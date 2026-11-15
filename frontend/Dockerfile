# The public entry point: Nginx serves the built React app and forwards /api to the Node instances.
# Build: docker build -t flashsale-web ./frontend

# --- Stage 1: build the static files (needs Node, Vite, Tailwind: ~hundreds of MB) ---
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html vite.config.js ./
COPY src ./src
RUN npm run build

# --- Stage 2: only Nginx + the built files (no Node, no node_modules, no source) ---
FROM nginx:1.29-alpine
# Files in templates/ go through envsubst at start-up: ${API_UPSTREAMS} becomes the list of API servers.
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
