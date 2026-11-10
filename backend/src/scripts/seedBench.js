// Benchmark data: 1000 upcoming events in a SEPARATE database. Used by benchmarks/run-cache-bench.ps1,
// which points MONGO_URI at .../flashsale_bench first. Refuses to touch any other database.
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import "../config/env.js";
import { connectDB, disconnectDB } from "../config/db.js";
import { connectRedis, disconnectRedis } from "../config/redis.js";
import { User } from "../models/user.model.js";
import { Event } from "../models/event.model.js";
import { hashPassword } from "../utils/password.js";
import { invalidate } from "../utils/cache.js";
import { logger } from "../utils/logger.js";

const COUNT = 1000;
const DAY = 24 * 60 * 60 * 1000;

await connectDB();
if (!mongoose.connection.name.endsWith("_bench")) {
  logger.error({ db: mongoose.connection.name }, "Refusing: seedBench only runs against a *_bench database");
  await disconnectDB();
  process.exit(1);
}

await Event.deleteMany({});
await User.deleteMany({});
const organizer = await User.create({
  name: "Bench Organizer",
  email: "bench-organizer@flashsale.dev",
  passwordHash: await hashPassword(randomUUID()), // nobody logs in as this user
  role: "organizer",
});

const now = Date.now();
await Event.insertMany(
  Array.from({ length: COUNT }, (_, i) => ({
    title: `Bench Event ${i + 1}`,
    venue: `Venue ${(i % 25) + 1}, City ${(i % 8) + 1}`,
    // ~250 characters, like a real short description, so responses have a realistic size.
    description: "Live performance with opening acts, food stalls and merchandise. Gates open two hours before the show. "
      .repeat(2)
      .trim(),
    eventDate: new Date(now + (1 + (i % 365)) * DAY + i * 60_000),
    saleStartsAt: new Date(now - DAY),
    totalSeats: 100 + (i % 50) * 100,
    soldSeats: 0,
    price: 499 + (i % 10) * 250,
    createdBy: organizer._id,
  }))
);
await Event.createIndexes(); // make sure the eventDate/createdBy indexes exist before the test

await connectRedis();
await invalidate([], "cache:events:*"); // start every benchmark with a cold cache
await disconnectRedis();

logger.info({ events: COUNT, db: mongoose.connection.name }, "Benchmark data seeded");
await disconnectDB();
