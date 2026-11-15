# One image for the API (default command) and the email worker (command: node src/worker.js).
# Build: docker build -t flashsale-backend ./backend

# --- Stage 1: install production dependencies only (no nodemon, no pino-pretty) ---
FROM node:24-alpine AS deps
WORKDIR /app
# Copied first and alone: this layer is reused from cache until package*.json change,
# so editing source code doesn't reinstall every dependency.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

# --- Stage 2: the runtime image: node_modules + source, nothing else ---
FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json ./
COPY --chown=node:node src ./src
# Never run as root: a compromised process can't take over the container.
USER node
EXPOSE 5000
# node directly, not "npm start": npm would sit in between and swallow the SIGTERM from "docker stop",
# so the graceful shutdown in server.js would never run.
CMD ["node", "src/server.js"]
