import { readFileSync } from "node:fs";
import { ReplyError } from "ioredis";
import { redis } from "../config/redis.js";
import { PAYMENT_GRACE_SECONDS } from "../config/booking.js";
import { AppError } from "../utils/AppError.js";
import { logger } from "../utils/logger.js";

// Everything about seats and holds that lives in Redis (models/ = MongoDB data, redis/ = Redis data).
// Services call these functions; they never build keys or run scripts themselves.

// Keys (D10). The seat counter has NO TTL: a TTL could delete it in the middle of a sale.
export const seatsKey = (eventId) => `event:${eventId}:seats`;
const holdKey = (holdId) => `hold:${holdId}`; // hash: userId, eventId, quantity, unitPrice, expiresAt, status
const userHoldKey = (userId, eventId) => `user:${userId}:hold:${eventId}`; // D57: one active hold per user per event
const EXPIRING = "holds:expiring"; // sorted set: holdId -> expiry time in ms (D58)

// Each script is sent to Redis once, then called by its SHA hash (EVALSHA).
const lua = (name) => readFileSync(new URL(`./lua/${name}.lua`, import.meta.url), "utf8");
redis.defineCommand("createHold", { numberOfKeys: 4, lua: lua("createHold") });
redis.defineCommand("claimHold", { numberOfKeys: 2, lua: lua("claimHold") });
redis.defineCommand("restoreHold", { numberOfKeys: 2, lua: lua("restoreHold") });
redis.defineCommand("endHold", { numberOfKeys: 2, lua: lua("endHold") });
redis.defineCommand("addSeats", { numberOfKeys: 1, lua: lua("addSeats") });

// Booking fails CLOSED: if Redis can't be reached, refuse with 503 rather than guess.
// (Event reads fail open instead, see utils/cache.js: a cache is optional, the seat counter isn't.)
async function run(command) {
  try {
    return await command();
  } catch (err) {
    if (err instanceof ReplyError) throw err; // Redis answered with an error, e.g. a script bug -> 500
    logger.warn({ reason: err.message }, "Redis unavailable for booking");
    throw new AppError(503, "BOOKING_UNAVAILABLE", "Booking is temporarily unavailable, please try again");
  }
}

export async function createHold({ holdId, userId, eventId, quantity, unitPrice, holdMs }) {
  const expiresAt = Date.now() + holdMs;
  const [result, value] = await run(() =>
    redis.createHold(seatsKey(eventId), userHoldKey(userId, eventId), holdKey(holdId), EXPIRING,
      holdId, userId, eventId, quantity, unitPrice, expiresAt, holdMs),
  );
  return { result, value, expiresAt };
}

// D63: NX = "only if it doesn't exist yet". If 3 servers rebuild at the same moment,
// the first one wins and the others change nothing. Returns "OK" if this call created it.
export const initCounter = (eventId, seats) => run(() => redis.set(seatsKey(eventId), seats, "NX"));

export async function getHold(holdId) {
  const hold = await run(() => redis.hgetall(holdKey(holdId)));
  if (!hold.status) return null; // HGETALL of a missing key returns {}
  return {
    id: holdId,
    userId: hold.userId,
    eventId: hold.eventId,
    status: hold.status,
    quantity: Number(hold.quantity),
    unitPrice: Number(hold.unitPrice),
    expiresAt: Number(hold.expiresAt),
  };
}

export async function claimHold(holdId, userId) {
  const now = Date.now();
  const [result, eventId, quantity, unitPrice] = await run(() =>
    redis.claimHold(holdKey(holdId), EXPIRING, holdId, userId, now, now + PAYMENT_GRACE_SECONDS * 1000),
  );
  return { result, eventId, quantity: Number(quantity), unitPrice: Number(unitPrice) };
}

export const restoreHold = (holdId) => run(() => redis.restoreHold(holdKey(holdId), EXPIRING, holdId));

export const endHold = (holdId, expectedStatus, returnSeats) =>
  run(() => redis.endHold(holdKey(holdId), EXPIRING, holdId, expectedStatus, returnSeats ? "1" : "0"));

// Holds whose time is up (or whose payment deadline passed), oldest first.
export const dueHolds = (limit) => run(() => redis.zrangebyscore(EXPIRING, "-inf", Date.now(), "LIMIT", 0, limit));

// Look at a stuck payment again later, so it doesn't block the expired holds behind it.
export const retryLater = (holdId, ms) => run(() => redis.zadd(EXPIRING, "XX", Date.now() + ms, holdId));

export async function getCounter(eventId) {
  const value = await run(() => redis.get(seatsKey(eventId)));
  return value === null ? null : Number(value);
}

// Live seats for a whole page of events in ONE round trip (MGET). null = no counter yet.
// Not wrapped in run(): event reads fail open, the caller falls back to MongoDB numbers.
export async function getCounters(eventIds) {
  if (eventIds.length === 0) return [];
  const values = await redis.mget(eventIds.map((id) => seatsKey(id)));
  return values.map((v) => (v === null ? null : Number(v)));
}

export const addSeats = (eventId, count) => run(() => redis.addSeats(seatsKey(eventId), count));

export const deleteCounter = (eventId) => run(() => redis.del(seatsKey(eventId)));
