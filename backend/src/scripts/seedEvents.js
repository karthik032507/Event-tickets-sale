// Demo events with dates RELATIVE to today, so a showcase never looks empty. Run: npm run seed:events
// Needs the admin to exist first (npm run seed:admin). Safe to re-run: old demo events are replaced.
import "../config/env.js"; // loads + validates .env (ADMIN_EMAIL is read below)
import { connectDB, disconnectDB } from "../config/db.js";
import { redis, connectRedis, disconnectRedis } from "../config/redis.js";
import { invalidate } from "../utils/cache.js";
import { seatsKey } from "../redis/holdStore.js";
import { User } from "../models/user.model.js";
import { Event } from "../models/event.model.js";
import { Booking } from "../models/booking.model.js";
import { logger } from "../utils/logger.js";

const DAY = 24 * 60 * 60 * 1000;
const daysFromNow = (d) => new Date(Date.now() + d * DAY);

// [title, venue, days from now, totalSeats, soldSeats, price, description]
const DEMO = [
  ["Midnight Echoes Live", "City Arena, Mumbai", 3, 500, 0, 2500,
    "A late-night synth-rock show with a full light rig. Doors open an hour before the first set."],
  ["Neon Beats Festival", "Riverside Grounds, Mumbai", 10, 1000, 0, 3500,
    "Two stages of electronic music by the river, from sunset until midnight. Food stalls on site."],
  ["Laugh Riot: Stand-up Night", "Central Hall, Bengaluru", 21, 200, 0, 999,
    "Five comics, one mic, ninety minutes. Strictly 18+."],
  ["Cricket Fan Park", "Open Grounds, Bengaluru", 45, 2000, 0, 499,
    "Watch the final on a giant screen with thousands of fans. Bring your team colours."],
  ["Monsoon Music Fest", "Lakeview Park, Pune", -7, 800, 800, 4999,
    "Folk, fusion and rain: the season's favourite open-air festival. Sold out."],
  ["Indie Acoustic Evening", "The Loft, Hyderabad", -30, 150, 120, 799,
    "An intimate unplugged night with three independent songwriters."],
];

const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
await connectDB();

const admin = adminEmail && (await User.findOne({ email: adminEmail }));
if (!admin) {
  logger.error("Admin not found. Run npm run seed:admin first.");
  await disconnectDB();
  process.exit(1);
}

const titles = DEMO.map((d) => d[0]);
await connectRedis();
// Replace the old demo events together with their bookings and Redis seat counters (D9: no orphans).
const old = await Event.find({ createdBy: admin._id, title: { $in: titles } }, "_id").lean();
const oldIds = old.map((e) => e._id);
await Booking.deleteMany({ event: { $in: oldIds } });
await Event.deleteMany({ _id: { $in: oldIds } });
if (oldIds.length) await redis.del(...oldIds.map((id) => seatsKey(id)));
await Event.insertMany(
  DEMO.map(([title, venue, days, totalSeats, soldSeats, price, description]) => ({
    title,
    venue,
    description,
    eventDate: daysFromNow(days),
    saleStartsAt: daysFromNow(Math.min(days - 2, 0)), // sale already open (past events: opened 2 days before)
    totalSeats,
    soldSeats,
    price,
    createdBy: admin._id,
  }))
);
// The data changed behind the API's back, so drop every cached event list/detail.
await invalidate([], "cache:events:*");
await disconnectRedis();

logger.info({ count: DEMO.length }, "Demo events seeded");
await disconnectDB();
