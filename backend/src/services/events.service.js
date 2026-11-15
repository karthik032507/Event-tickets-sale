import { Event } from "../models/event.model.js";
import { AppError } from "../utils/AppError.js";
import { logger } from "../utils/logger.js";
import { cached, invalidate } from "../utils/cache.js";
import { paginate } from "../utils/paginate.js";
import * as holdStore from "../redis/holdStore.js";

// Public fields + organizer name for list/detail responses.
const ORGANIZER = { path: "createdBy", select: "name" };

// Cache keys (D10, D12). The list key includes every query param, so each page is cached separately.
const CACHE_TTL_SECONDS = 60;
const listKey = ({ when, page, limit, category = "all" }) => `cache:events:list:${when}:${category}:${page}:${limit}`;

// User text goes into a regex: escape it, or "a.*" or "(((((" would become a pattern (slow, or an error).
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const detailKey = (id) => `cache:events:${id}`;
const LIST_PATTERN = "cache:events:list:*";

// Seats left is added AFTER the cache read, so it is never cached (D12).
// Live value = the Redis seat counter, which also subtracts seats on hold. One MGET for a whole page.
// No counter yet (nobody has held a seat) or Redis down -> totalSeats - soldSeats.
async function withSeatsLeft(events) {
  let live = [];
  try {
    live = await holdStore.getCounters(events.map((e) => e._id));
  } catch (err) {
    logger.warn({ reason: err.message }, "Seat counters unavailable, using MongoDB numbers");
  }
  return events.map((e, i) => ({ ...e, seatsLeft: live[i] ?? e.totalSeats - e.soldSeats }));
}

// Writes call this AFTER the Mongo write succeeds. Delete (not update) the cached copies:
// the next read reloads fresh data from Mongo.
const invalidateEventCache = (id) => invalidate([detailKey(id)], LIST_PATTERN);

async function eventPage(filter, sort, pageOpts) {
  const { items, ...meta } = await paginate(Event, filter, { sort, populate: ORGANIZER, ...pageOpts });
  return { events: items, ...meta };
}

// Public list: cached. Returns { data, cache } so the controller can set the X-Cache header (D54).
export async function listEvents(query) {
  const load = () => {
    const now = new Date();
    const { when, category, q } = query;
    const filter = when === "upcoming" ? { eventDate: { $gte: now } } : when === "past" ? { eventDate: { $lt: now } } : {};
    if (category) filter.category = category;
    if (q) {
      const pattern = new RegExp(escapeRegex(q), "i");
      filter.$or = [{ title: pattern }, { venue: pattern }];
    }
    // Upcoming: soonest first. Past: most recent first.
    const sort = when === "past" ? { eventDate: -1 } : { eventDate: 1 };
    return eventPage(filter, sort, query);
  };
  // Searches are NOT cached: every typed string would become its own key (endless, rarely reused keys).
  // Category pages are a handful of fixed keys, so they are.
  const { data, cache } = query.q ? { data: await load(), cache: "BYPASS" } : await cached(listKey(query), CACHE_TTL_SECONDS, load);
  return { data: { ...data, events: await withSeatsLeft(data.events) }, cache };
}

// Organizer dashboard: NOT cached. Low traffic, and organizers expect to see their own edits instantly.
export async function listMyEvents(userId, pageOpts) {
  const data = await eventPage({ createdBy: userId }, { eventDate: -1 }, pageOpts);
  return { ...data, events: await withSeatsLeft(data.events) };
}

// The event document (cached), without live seats. Holds use it for the sale dates and price.
// Careful: a cached copy is parsed JSON, so its dates are strings, not Date objects.
export function loadEvent(id) {
  return cached(detailKey(id), CACHE_TTL_SECONDS, async () => {
    const event = await Event.findById(id).populate(ORGANIZER).lean();
    if (!event) throw new AppError(404, "EVENT_NOT_FOUND", "Event not found"); // thrown = not cached
    return event;
  });
}

export async function getEvent(id) {
  const { data, cache } = await loadEvent(id);
  const [event] = await withSeatsLeft([data]);
  return { data: event, cache };
}

export async function createEvent(userId, data) {
  const event = await Event.create({ ...data, saleStartsAt: data.saleStartsAt ?? new Date(), createdBy: userId });
  await invalidateEventCache(event._id); // the new event must show up in the cached lists
  const [created] = await withSeatsLeft([event.toJSON()]);
  return created;
}

// Load the event and check that the caller owns it (admins can manage any event).
// Always reads Mongo, never the cache: write decisions must not be based on a stale copy.
export async function findOwnedEvent(id, user) {
  const event = await Event.findById(id).lean();
  if (!event) throw new AppError(404, "EVENT_NOT_FOUND", "Event not found");
  if (user.role !== "admin" && String(event.createdBy) !== user.id) {
    throw new AppError(403, "FORBIDDEN", "You can only manage your own events");
  }
  return event;
}

// D65: is the sale live? A seat counter in Redis also counts: people have been holding seats,
// even if the organizer later moved saleStartsAt into the future.
async function saleHasStarted(event) {
  return event.saleStartsAt <= new Date() || (await holdStore.getCounter(event._id)) !== null;
}

export async function updateEvent(id, user, changes) {
  const event = await findOwnedEvent(id, user);

  // D47 on the merged result: e.g. only saleStartsAt sent -> compare with the stored eventDate.
  if (changes.eventDate && changes.eventDate <= new Date()) {
    throw new AppError(400, "VALIDATION_ERROR", "Event date must be in the future");
  }
  const eventDate = changes.eventDate ?? event.eventDate;
  const saleStartsAt = changes.saleStartsAt ?? event.saleStartsAt;
  if (saleStartsAt >= eventDate) {
    throw new AppError(400, "VALIDATION_ERROR", "Sale must start before the event");
  }

  const filter = { _id: id };
  if (changes.totalSeats !== undefined) {
    // D48: totalSeats may never drop below soldSeats.
    // The check is INSIDE the update filter, so check + write are one atomic step.
    filter.soldSeats = { $lte: changes.totalSeats };
    if (await saleHasStarted(event)) {
      // D65: during a sale seats can only be added. Removing them could take away seats people are holding.
      if (changes.totalSeats < event.totalSeats) {
        throw new AppError(409, "SALE_IN_PROGRESS", "Once the sale has started, seats can only be added, not removed");
      }
      filter.totalSeats = { $lte: changes.totalSeats }; // same rule inside the filter, in case another edit lands first
    }
  }

  // returnDocument "before": the document as it was, so we know exactly how many seats were added.
  const before = await Event.findOneAndUpdate(filter, { $set: changes }, { returnDocument: "before", runValidators: true }).lean();
  if (!before) {
    throw new AppError(409, "SEATS_BELOW_SOLD", "totalSeats can't be lower than seats already sold");
  }

  const added = (changes.totalSeats ?? before.totalSeats) - before.totalSeats;
  if (added > 0) await holdStore.addSeats(id, added); // the live counter grows by the same amount (D65)
  await invalidateEventCache(id);

  const updated = await Event.findById(id).populate(ORGANIZER).lean();
  const [result] = await withSeatsLeft([updated]);
  return result;
}

export async function deleteEvent(id, user) {
  const event = await findOwnedEvent(id, user);
  // Seats on hold aren't in MongoDB yet. The Redis counter shows them: counter < totalSeats - soldSeats.
  const counter = await holdStore.getCounter(id);
  if (counter !== null && counter < event.totalSeats - event.soldSeats) {
    throw new AppError(409, "EVENT_HAS_HOLDS", "People are holding seats for this event right now");
  }
  // D9: delete only if nothing is sold. Same atomic trick: the condition is part of the delete.
  const { deletedCount } = await Event.deleteOne({ _id: id, soldSeats: 0 });
  if (deletedCount === 0) {
    throw new AppError(409, "EVENT_HAS_BOOKINGS", "Events with confirmed bookings can't be deleted");
  }
  await holdStore.deleteCounter(id); // D9: the event's Redis keys go too
  await invalidateEventCache(id);
}
