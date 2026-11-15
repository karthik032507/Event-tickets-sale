import pino from "pino";
import { env } from "../config/env.js";

const isDev = env.NODE_ENV === "development";

// Development: debug level, pretty coloured output.
// Production: info level, raw JSON (one object per line) for log tools.
export const logger = pino({
  level: isDev ? "debug" : "info",
  // Every line says which instance wrote it: with 3 APIs behind Nginx, logs interleave.
  base: { instance: env.INSTANCE_ID },
  // Credentials never reach the logs (D41).
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      'res.headers["set-cookie"]',
      "password",
      "*.password",
    ],
    censor: "[REDACTED]",
  },
  ...(isDev && {
    transport: {
      target: "pino-pretty",
      options: { colorize: true, translateTime: "SYS:HH:MM:ss" },
    },
  }),
});
