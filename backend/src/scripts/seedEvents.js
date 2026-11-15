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
// N days from today at 7:30 pm India time (14:00 UTC), like real event listings; sales open at 10:00 am IST.
const atIst = (d, utcHour, utcMinute) => {
  const date = new Date(Date.now() + d * DAY);
  date.setUTCHours(utcHour, utcMinute, 0, 0);
  return date;
};
const daysFromNow = (d) => atIst(d, 14, 0);
const saleOpens = (d) => (d === 0 ? new Date(Date.now() - 60_000) : atIst(d, 4, 30)); // 0 = open right now

// [title, category, venue, days from now, totalSeats, soldSeats, price, description]
// Negative days = past event. A positive "sale in" value below makes the sale open later (see saleStartsAt).
const DEMO = [
  ["Midnight Echoes Live", "music", "City Arena, Mumbai", 3, 500, 410, 2500,
    "A late-night synth-rock show with a full light rig and a two-hour set. Doors open an hour before the first act; the support band is on at 8:30 pm."],
  ["Neon Beats Festival", "festival", "Riverside Grounds, Mumbai", 10, 1000, 120, 3500,
    "Two stages of electronic music by the river, from sunset until midnight. Food trucks, chill-out zone and free water refills on site."],
  ["Laugh Riot: Stand-up Night", "comedy", "Central Hall, Bengaluru", 6, 200, 35, 999,
    "Five comics, one mic, ninety minutes of new material. Strictly 18+."],
  ["Cricket Fan Park: The Final", "sports", "Open Grounds, Bengaluru", 14, 2000, 650, 499,
    "Watch the final on a 40-foot screen with thousands of fans. Bring your team colours; face painting at the gate."],
  ["Hamlet, Reimagined", "theatre", "Prithvi Stage, Mumbai", 8, 120, 30, 1499,
    "A 90-minute modern staging of Shakespeare's tragedy, performed in the round. Recommended for ages 14+."],
  ["Sufi Nights Under the Stars", "music", "Qutub Lawns, Delhi", 18, 600, 90, 1999,
    "An open-air evening of qawwali and Sufi poetry with live percussion. Blankets and cushions provided."],
  ["Street Food & Indie Fest", "festival", "Jayanagar Grounds, Bengaluru", 25, 1500, 200, 299,
    "Fifty food stalls, three indie bands and a flea market across one long Sunday afternoon."],
  ["Pro Kabaddi Weekend", "sports", "Indoor Stadium, Pune", 30, 3000, 400, 699,
    "Back-to-back league matches with a halftime show. Gates open 90 minutes before the first raid."],
  ["Improv Jam: Make 'Em Laugh", "comedy", "The Little Theatre, Hyderabad", 40, 150, 0, 599,
    "No script, no safety net: the audience writes the scenes. Pre-sale opens soon."],
  ["Monsoon Music Fest", "festival", "Lakeview Park, Pune", -7, 800, 800, 4999,
    "Folk, fusion and rain: the season's favourite open-air festival."],
  ["Indie Acoustic Evening", "music", "The Loft, Hyderabad", -30, 150, 120, 799,
    "An intimate unplugged night with three independent songwriters."],
];
const SALE_OPENS_LATER = { "Improv Jam: Make 'Em Laugh": 3 }; // title -> sale opens in N days (shows a countdown)

const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
await connectDB();

const admin = adminEmail && (await User.findOne({ email: adminEmail }));
if (!admin) {
  logger.error("Admin not found. Run npm run seed:admin first.");
  await disconnectDB();
  process.exit(1);
}

const titles = [...DEMO.map((d) => d[0]), "Cricket Fan Park"]; // + older demo titles that were renamed
await connectRedis();
// Replace the old demo events together with their bookings and Redis seat counters (D9: no orphans).
const old = await Event.find({ createdBy: admin._id, title: { $in: titles } }, "_id").lean();
const oldIds = old.map((e) => e._id);
await Booking.deleteMany({ event: { $in: oldIds } });
await Event.deleteMany({ _id: { $in: oldIds } });
if (oldIds.length) await redis.del(...oldIds.map((id) => seatsKey(id)));
await Event.insertMany(
  DEMO.map(([title, category, venue, days, totalSeats, soldSeats, price, description]) => ({
    title,
    category,
    venue,
    description,
    eventDate: daysFromNow(days),
    // Sale already open (past events: opened 2 days before), except the "pre-sale soon" demo.
    saleStartsAt: saleOpens(SALE_OPENS_LATER[title] ?? Math.min(days - 2, 0)),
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
