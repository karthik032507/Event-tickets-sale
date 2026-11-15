import express from "express";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import { pinoHttp } from "pino-http";
import { env } from "./config/env.js";
import { logger } from "./utils/logger.js";
import healthRoutes from "./routes/health.routes.js";
import authRoutes from "./routes/auth.routes.js";
import usersRoutes from "./routes/users.routes.js";
import eventsRoutes from "./routes/events.routes.js";
import holdsRoutes from "./routes/holds.routes.js";
import bookingsRoutes from "./routes/bookings.routes.js";
import { notFound, errorHandler } from "./middleware/errorHandler.js";

export const app = express();

// Behind Nginx the client's IP arrives in X-Forwarded-For. Trusting that header on a directly
// reachable server would let anyone pick their own IP and dodge the rate limits (D69).
if (env.TRUST_PROXY) app.set("trust proxy", 1); // 1 = exactly one proxy in front of us

// 0. Which instance answered (visible in DevTools): shows Nginx spreading requests over api1/api2/api3.
app.use((req, res, next) => {
  res.set("X-Served-By", env.INSTANCE_ID);
  next();
});

// 1. Request logging (method, url, status, response time). Health checks are skipped: they'd flood the logs.
app.use(pinoHttp({ logger, autoLogging: { ignore: (req) => req.url === "/health" } }));

// 2. Security headers + which frontend origin may call this API.
app.use(helmet());
// credentials: true lets the browser send/receive the refresh-token cookie cross-origin.
app.use(cors({ origin: env.CLIENT_ORIGIN, credentials: true }));

// 3. Parse JSON bodies into req.body, and cookies into req.cookies.
app.use(express.json());
app.use(cookieParser());

// 4. Routes.
app.use("/health", healthRoutes);
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/users", usersRoutes);
app.use("/api/v1/events", eventsRoutes);
app.use("/api/v1/holds", holdsRoutes);
app.use("/api/v1/bookings", bookingsRoutes);

// 5. Nothing matched -> 404, then every error ends up in one place.
app.use(notFound);
app.use(errorHandler);
