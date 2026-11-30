import Redis from "ioredis";
import { env } from "./env.js";
import { logger } from "../utils/logger.js";

// Where Redis is. Either REDIS_URL (one string, what hosted Redis like Render gives you:
// redis://user:password@host:port, rediss:// = TLS) or REDIS_HOST + REDIS_PORT (Docker / local).
// Shared by every Redis client: this one, the BullMQ queue and the worker.
export const redisConnection = (() => {
  if (!env.REDIS_URL) return { host: env.REDIS_HOST, port: env.REDIS_PORT };
  const url = new URL(env.REDIS_URL);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    ...(url.username && { username: decodeURIComponent(url.username) }),
    ...(url.password && { password: decodeURIComponent(url.password) }),
    ...(url.protocol === "rediss:" && { tls: {} }),
  };
})();

export const redis = new Redis({
  ...redisConnection,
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
