import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { redis } from "../config/redis.js";
import { env } from "../config/env.js";
import { AppError } from "../utils/AppError.js";
import { logger } from "../utils/logger.js";

redis.defineCommand("rateLimit", {
  numberOfKeys: 1,
  lua: readFileSync(new URL("../redis/lua/rateLimit.lua", import.meta.url), "utf8"),
});

// Who is "one client" (D69): the user when logged in, otherwise the IP.
// req.ip honours X-Forwarded-For only when `trust proxy` is on (Phase 10, behind Nginx).
// Node reports IPv4 clients on a dual-stack socket as "::ffff:1.2.3.4"; keep the plain IPv4 form.
export const byIp = (req) => `ip:${req.ip.replace(/^::ffff:/, "")}`;
export const byUser = (req) => `user:${req.user.id}`;

// rateLimit({ name: "login", limit: 5, windowSec: 60, keyBy: byIp })
// Key rl:{name}:{client} (D10). Answers 429 + Retry-After when the client is over the limit (D70).
export function rateLimit({ name, limit, windowSec, keyBy = byIp }) {
  const windowMs = windowSec * 1000;

  return async (req, res, next) => {
    if (!env.RATE_LIMIT_ENABLED) return next(); // benchmark flag, like CACHE_ENABLED

    let allowed, remaining, retryAfterMs;
    try {
      [allowed, remaining, retryAfterMs] = await redis.rateLimit(
        `rl:${name}:${keyBy(req)}`, Date.now(), windowMs, limit, randomUUID(),
      );
    } catch (err) {
      // D71 fail open: a protection that can't be checked must not take the whole API down.
      logger.warn({ name, reason: err.message }, "Rate limit check failed, allowing the request");
      return next();
    }

    // Standard headers, so clients can pace themselves before hitting 429.
    // A route with two limiters (login: per IP, then per email) reports the tighter one.
    const current = res.get("RateLimit-Remaining");
    if (current === undefined || remaining < Number(current)) {
      res.set({
        "RateLimit-Limit": limit,
        "RateLimit-Remaining": remaining,
        "RateLimit-Reset": Math.ceil((allowed ? windowMs : retryAfterMs) / 1000),
      });
    }
    if (!allowed) {
      const seconds = Math.ceil(retryAfterMs / 1000);
      res.set("Retry-After", seconds);
      throw new AppError(429, "RATE_LIMITED", `Too many requests, try again in ${seconds} s`, { retryAfterSeconds: seconds });
    }
    next();
  };
}
