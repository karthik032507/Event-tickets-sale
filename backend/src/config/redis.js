import Redis from "ioredis";
import { env } from "./env.js";
import { logger } from "../utils/logger.js";

export const redis = new Redis({
  host: env.REDIS_HOST,
  port: env.REDIS_PORT,
  lazyConnect: true, // connect only when connectRedis() is called
  enableOfflineQueue: false, // while disconnected, commands fail at once instead of waiting forever
});

// Connection drops while running: ioredis reconnects by itself, we only log it.
redis.on("error", (err) => logger.warn({ err: err.message }, "Redis error"));
redis.on("reconnecting", () => logger.warn("Redis reconnecting"));
redis.on("ready", () => logger.info("Redis ready"));

export async function connectRedis() {
  try {
    await redis.connect();
  } catch (err) {
    // Unreachable at startup: fail fast, same as Mongo (D24).
    logger.fatal({ err }, "Redis connection failed, exiting");
    process.exit(1);
  }
}

export async function disconnectRedis() {
  await redis.quit();
  logger.info("Redis connection closed");
}
