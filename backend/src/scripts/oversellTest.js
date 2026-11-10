// D66: prove the booking engine never oversells and never double-books.
//   1. 500 users each try to hold 1 seat of a 100-seat event, all at the same moment.
//   2. Every winner pays TWICE at once with the same Idempotency-Key (a double-click),
//      then retries with that key until it gets its booking.
//   3. Count everything in Redis and MongoDB.
// For comparison it first runs the naive version (GET, check in Node, DECRBY) straight against Redis.
//
// Needs the API running (npm run dev). Run: npm run test:oversell
// Works in the dev database and deletes its test users, event and bookings at the end.
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import mongoose from "mongoose";
import { env } from "../config/env.js";
import { connectDB, disconnectDB } from "../config/db.js";
import { redis, connectRedis, disconnectRedis } from "../config/redis.js";
import { User } from "../models/user.model.js";
import { Event } from "../models/event.model.js";
import { Booking } from "../models/booking.model.js";
import { hashPassword } from "../utils/password.js";
import { signAccessToken } from "../services/auth.service.js";
import { seatsKey } from "../redis/holdStore.js";

const USERS = 500;
const SEATS = 100;
const API = process.env.API_URL ?? `http://127.0.0.1:${env.PORT}/api/v1`;
const HEALTH_URL = `${API.replace(/\/api\/v1$/, "")}/health`;
const EMAIL_SUFFIX = "@oversell.test";
const TITLE = "Oversell Test Event";
const RESULTS_DIR = new URL("../../../benchmarks/results/", import.meta.url);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const checks = [];
const check = (name, ok, detail) => checks.push({ name, ok, detail });

async function call(method, path, token, { body, headers } = {}) {
  try {
    const res = await fetch(`${API}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...headers },
      body: body && JSON.stringify(body),
    });
    return { status: res.status, body: await res.json(), replayed: res.headers.get("idempotent-replayed") === "true" };
  } catch (err) {
    // The request never got an answer. Counted, so the checks below fail visibly.
    return { status: 0, body: { error: { code: "NETWORK_ERROR", message: err.cause?.code ?? err.message } } };
  }
}

// Open the connections before the race, like users already sitting on the event page.
// Otherwise 500 TCP handshakes hit Windows at the same instant and some get refused.
// It also makes the race tighter: all 500 requests then arrive within milliseconds.
async function warmUpConnections(count) {
  await Promise.all(
    Array.from({ length: count }, async () => {
      for (let attempt = 0; attempt < 5; attempt++) {
        try {
          await (await fetch(HEALTH_URL)).arrayBuffer(); // read the body so the connection can be reused
          return;
        } catch {
          await sleep(200); // GET /health is safe to repeat
        }
      }
    }),
  );
}
// How many operations MongoDB executed (server-wide counters), to see what each phase costs the database.
const mongoOps = async () => (await mongoose.connection.db.admin().serverStatus()).opcounters;
const opsSince = (before, after) => ({
  queries: Number(after.query) - Number(before.query),
  inserts: Number(after.insert) - Number(before.insert),
  updates: Number(after.update) - Number(before.update),
});
const code = (r) => r.body?.error?.code ?? r.status;
const tally = (responses) =>
  responses.reduce((t, r) => ({ ...t, [code(r)]: (t[code(r)] ?? 0) + 1 }), {});

// Remove everything a previous run created. (Its leftover holds, if any, expire on their own.)
async function cleanup() {
  const events = await Event.find({ title: TITLE }, "_id").lean();
  const eventIds = events.map((e) => e._id);
  await Booking.deleteMany({ event: { $in: eventIds } });
  await Event.deleteMany({ _id: { $in: eventIds } });
  await User.deleteMany({ email: { $regex: `${EMAIL_SUFFIX.replace(".", "\\.")}$` } });
  if (eventIds.length) await redis.del(...eventIds.map((id) => seatsKey(id)));
}

// What a naive server does: read the counter, decide in Node, then write.
// Every await is a gap where other requests run, so they all read "100" before anyone writes.
async function naiveRace() {
  const key = "oversell:naive:seats";
  await redis.set(key, SEATS);
  let granted = 0;
  await Promise.all(
    Array.from({ length: USERS }, async () => {
      const seats = Number(await redis.get(key));
      if (seats >= 1) {
        await redis.decrby(key, 1);
        granted++;
      }
    }),
  );
  const counter = Number(await redis.get(key));
  await redis.del(key);
  return { granted, counter, oversold: Math.max(0, granted - SEATS) };
}

async function main() {
  await connectDB();
  await connectRedis();
  try {
    await fetch(HEALTH_URL);
  } catch {
    throw new Error(`API not reachable at ${API}. Start it first: npm run dev`);
  }
  await cleanup();

  // --- Setup: 500 users with tokens, one event with 100 seats, sale already open ---
  const passwordHash = await hashPassword(randomUUID()); // nobody logs in as these users
  const users = await User.insertMany(
    Array.from({ length: USERS }, (_, i) => ({
      name: `Racer ${i + 1}`,
      email: `racer${String(i + 1).padStart(3, "0")}${EMAIL_SUFFIX}`,
      passwordHash,
    })),
  );
  const tokens = users.map((u) => signAccessToken(u));
  const event = await Event.create({
    title: TITLE,
    venue: "Test Arena",
    eventDate: new Date(Date.now() + 30 * 24 * 3600 * 1000),
    saleStartsAt: new Date(Date.now() - 60 * 1000),
    totalSeats: SEATS,
    price: 500,
    createdBy: users[0]._id,
  });
  const eventId = String(event._id);

  // --- 0. Naive version, for comparison ---
  const naive = await naiveRace();

  // --- 1. The race: 500 holds at once ---
  await warmUpConnections(USERS);
  const opsBeforeHolds = await mongoOps();
  let started = performance.now();
  const holdResponses = await Promise.all(
    tokens.map((token) => call("POST", "/holds", token, { body: { eventId, quantity: 1 } })),
  );
  const holdPhase = { ms: Math.round(performance.now() - started), mongo: opsSince(opsBeforeHolds, await mongoOps()) };
  const holdCounts = tally(holdResponses);
  const winners = holdResponses
    .map((r, i) => ({ r, token: tokens[i] }))
    .filter(({ r }) => r.status === 201)
    .map(({ r, token }) => ({ token, holdId: r.body.hold.id, key: randomUUID() }));
  const counterAfterHolds = Number(await redis.get(seatsKey(eventId)));

  check("exactly 100 holds granted", winners.length === SEATS, `${winners.length} granted`);
  check("the other 400 got SOLD_OUT", holdCounts.SOLD_OUT === USERS - SEATS, JSON.stringify(holdCounts));
  check("Redis counter is 0 after the race", counterAfterHolds === 0, `counter = ${counterAfterHolds}`);

  // --- 2. Pay: each winner sends the same payment twice at the same moment ---
  const pay = (w) => call("POST", `/holds/${w.holdId}/pay`, w.token, { headers: { "Idempotency-Key": w.key } });
  const opsBeforePay = await mongoOps();
  started = performance.now();
  const doubleClicks = await Promise.all(winners.flatMap((w) => [pay(w), pay(w)]));
  const payPhase = { ms: Math.round(performance.now() - started), mongo: opsSince(opsBeforePay, await mongoOps()) };
  const firstRound = {
    newBookings: doubleClicks.filter((r) => r.status === 201 && !r.replayed).length,
    replays: doubleClicks.filter((r) => r.status === 201 && r.replayed).length,
    inProgress: doubleClicks.filter((r) => code(r) === "PAYMENT_IN_PROGRESS").length,
    other: doubleClicks.filter((r) => r.status !== 201 && code(r) !== "PAYMENT_IN_PROGRESS").map(code),
  };

  // Retry every payment with its key until it answers 201 (like a client after a timeout).
  const bookingIdsPerHold = new Map(winners.map((w) => [w.holdId, new Set()]));
  doubleClicks.forEach((r, i) => {
    if (r.status === 201) bookingIdsPerHold.get(winners[Math.floor(i / 2)].holdId).add(r.body.booking._id);
  });
  let retriesReplayed = 0;
  await Promise.all(
    winners.map(async (w) => {
      for (let attempt = 0; attempt < 10; attempt++) {
        const r = await pay(w);
        if (r.status === 201) {
          bookingIdsPerHold.get(w.holdId).add(r.body.booking._id);
          if (r.replayed) retriesReplayed++;
          return;
        }
        await sleep(300);
      }
    }),
  );
  // A different key on an already-paid hold must not create a second booking.
  const otherKey = await Promise.all(
    winners.slice(0, 10).map((w) => call("POST", `/holds/${w.holdId}/pay`, w.token, { headers: { "Idempotency-Key": randomUUID() } })),
  );

  const idsPerHold = [...bookingIdsPerHold.values()].map((s) => s.size);
  check("first round: exactly one new booking per hold", firstRound.newBookings === SEATS, JSON.stringify(firstRound));
  check("every retry with the same key returned the booking again", retriesReplayed === SEATS, `${retriesReplayed} replayed`);
  check("each hold maps to exactly one booking id", idsPerHold.every((n) => n === 1), `sizes: ${[...new Set(idsPerHold)]}`);
  check("a different key on a paid hold is refused", otherKey.every((r) => code(r) === "HOLD_ALREADY_PAID"), JSON.stringify(tally(otherKey)));

  // --- 3. Count the truth in MongoDB and Redis ---
  const [stats] = await Booking.aggregate([
    { $match: { event: event._id } },
    { $group: { _id: null, bookings: { $sum: 1 }, seats: { $sum: "$quantity" }, holds: { $addToSet: "$holdId" }, users: { $addToSet: "$user" } } },
  ]);
  const saved = await Event.findById(eventId).lean();
  const finalCounter = Number(await redis.get(seatsKey(eventId)));
  const seatsSold = stats?.seats ?? 0;

  check("MongoDB: 100 bookings for 100 seats", stats?.bookings === SEATS && seatsSold === SEATS, `${stats?.bookings} bookings, ${seatsSold} seats`);
  check("MongoDB: no hold or user booked twice", stats?.holds.length === SEATS && stats?.users.length === SEATS,
    `${stats?.holds.length} distinct holds, ${stats?.users.length} distinct users`);
  check("event.soldSeats = 100", saved.soldSeats === SEATS, `soldSeats = ${saved.soldSeats}`);
  check("Redis counter still 0", finalCounter === 0, `counter = ${finalCounter}`);

  const passed = checks.every((c) => c.ok);
  const summary = {
    test: "Phase 5 oversell test (D66)",
    date: new Date().toISOString(),
    setup: { users: USERS, seats: SEATS, quantityPerHold: 1, api: "single Node process (npm run dev)" },
    naiveReadCheckWrite: naive,
    luaEngine: {
      holdResponses: holdCounts,
      counterAfterHolds,
      paymentsFirstRound: firstRound,
      retriesReplayed,
      differentKeyOnPaidHold: tally(otherKey),
      mongo: { bookings: stats?.bookings ?? 0, seatsSold, soldSeatsField: saved.soldSeats },
      oversold: Math.max(0, seatsSold - SEATS),
      doubleBookings: (stats?.bookings ?? 0) - (stats?.holds.length ?? 0),
    },
    // Cost of each phase. Times are wall-clock through Docker Desktop's slow port forwarding
    // (13-18 ms per call on this laptop): useful for before/after comparisons, not as benchmark numbers.
    cost: { holdRace: holdPhase, paymentsFirstRound: payPhase },
    checks,
    passed,
  };

  console.log(`\nNaive read-check-write: ${naive.granted} holds granted for ${SEATS} seats -> oversold by ${naive.oversold} (counter ${naive.counter})`);
  console.log(`Lua booking engine:     ${winners.length} holds granted for ${SEATS} seats -> oversold by ${summary.luaEngine.oversold}\n`);
  for (const c of checks) console.log(`${c.ok ? "PASS" : "FAIL"}  ${c.name.padEnd(58)} ${c.detail}`);
  console.log(`\nHold race:  ${holdPhase.ms} ms, MongoDB ${JSON.stringify(holdPhase.mongo)}`);
  console.log(`Payments:   ${payPhase.ms} ms, MongoDB ${JSON.stringify(payPhase.mongo)}`);
  console.log(`\n${passed ? "ALL CHECKS PASSED" : "SOME CHECKS FAILED"}`);

  mkdirSync(RESULTS_DIR, { recursive: true });
  const outFile = `phase5-oversell-${process.env.LABEL ?? "latest"}.json`; // LABEL=run1 names the file
  writeFileSync(new URL(outFile, RESULTS_DIR), JSON.stringify(summary, null, 2) + "\n");
  console.log(`Saved benchmarks/results/${outFile}`);
  process.exitCode = passed ? 0 : 1;

  if (!process.argv.includes("--keep")) await cleanup();
}

try {
  await main();
} catch (err) {
  // fetch() errors say only "fetch failed"; the real reason (e.g. ECONNRESET) is in err.cause.
  console.error(err.message, err.cause ? `(${err.cause.code ?? ""} ${err.cause.message})` : "");
  process.exitCode = 1;
} finally {
  await disconnectRedis();
  await disconnectDB();
}
