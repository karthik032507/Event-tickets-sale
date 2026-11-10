import { redis } from "../config/redis.js";
import { env } from "../config/env.js";
import { logger } from "./logger.js";
import { singleFlight } from "./singleFlight.js";

// Concurrent misses for the same key share one database load (stops a stampede when a hot key expires).
const loadOnce = singleFlight();

// Cache-aside (D50): look in Redis first; on a miss, load from Mongo and keep a copy with a TTL.
// Returns { data, cache }, where cache is "HIT", "MISS" or "BYPASS" (cache off, or Redis unreachable).
export async function cached(key, ttlSeconds, load) {
  if (!env.CACHE_ENABLED) return { data: await load(), cache: "BYPASS" };

  let stored;
  try {
    stored = await redis.get(key);
  } catch (err) {
    // D52 fail open: the cache only makes reads faster, so a Redis problem must not break them.
    logger.warn({ key, reason: err.message }, "Cache read failed, using the database");
    return { data: await load(), cache: "BYPASS" };
  }
  if (stored !== null) return { data: JSON.parse(stored), cache: "HIT" };

  const data = await loadOnce(key, async () => {
    const fresh = await load(); // if this throws (e.g. 404), nothing is cached
    // Not awaited: the response doesn't wait for the cache write. If it fails, the next request is just another miss.
    redis
      .set(key, JSON.stringify(fresh), "EX", ttlSeconds)
      .catch((err) => logger.warn({ key, reason: err.message }, "Cache write failed"));
    return fresh;
  });
  return { data, cache: "MISS" };
}

// Delete exact keys plus every key matching a pattern (D51).
// SCAN walks the keys in small batches, so Redis keeps serving everyone else. KEYS would block it.
export async function invalidate(keys = [], pattern) {
  try {
    const toDelete = [...keys];
    if (pattern) {
      let cursor = "0";
      do {
        const [next, found] = await redis.scan(cursor, "MATCH", pattern, "COUNT", 100);
        toDelete.push(...found);
        cursor = next;
      } while (cursor !== "0"); // "0" = SCAN has visited every key
    }
    if (toDelete.length) await redis.del(...toDelete);
  } catch (err) {
    // The database write already succeeded. The TTL limits how long stale data can live (D12).
    logger.warn({ reason: err.message }, "Cache invalidation failed, entries will expire by TTL");
  }
}
