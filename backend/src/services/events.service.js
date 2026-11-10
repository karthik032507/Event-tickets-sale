import { Event } from "../models/event.model.js";
import { AppError } from "../utils/AppError.js";
import { cached, invalidate } from "../utils/cache.js";

// Public fields + organizer name for list/detail responses.
const ORGANIZER = { path: "createdBy", select: "name" };

// Cache keys (D10, D12). The list key includes every query param, so each page is cached separately.
const CACHE_TTL_SECONDS = 60;
const listKey = ({ when, page, limit }) => `cache:events:list:${when}:${page}:${limit}`;
const detailKey = (id) => `cache:events:${id}`;
const LIST_PATTERN = "cache:events:list:*";

// Seats left is added AFTER the cache, so it is never cached (D12).
// Phase 3/4: capacity - confirmed sales. Phase 5 swaps this for the live Redis counter (which also subtracts holds).
const withSeatsLeft = (e) => ({ ...e, seatsLeft: e.totalSeats - e.soldSeats });

// Writes call this AFTER the Mongo write succeeds. Delete (not update) the cached copies:
// the next read reloads fresh data from Mongo.
const invalidateEventCache = (id) => invalidate([detailKey(id)], LIST_PATTERN);

async function paginate(filter, sort, { page, limit }) {
  // Run both queries at the same time instead of one after the other.
  const [events, total] = await Promise.all([
    Event.find(filter)
      .sort(sort)
      .skip((page - 1) * limit)
      .limit(limit)
      .populate(ORGANIZER)
      .lean(), // plain JS objects: faster, we don't need Mongoose document methods
    Event.countDocuments(filter),
  ]);
  return { events, page, limit, total, totalPages: Math.ceil(total / limit) };
}

// Public list: cached. Returns { data, cache } so the controller can set the X-Cache header (D54).
export async function listEvents(query) {
  const { data, cache } = await cached(listKey(query), CACHE_TTL_SECONDS, () => {
    const now = new Date();
    const { when } = query;
    const filter = when === "upcoming" ? { eventDate: { $gte: now } } : when === "past" ? { eventDate: { $lt: now } } : {};
    // Upcoming: soonest first. Past: most recent first.
    const sort = when === "past" ? { eventDate: -1 } : { eventDate: 1 };
    return paginate(filter, sort, query);
  });
  return { data: { ...data, events: data.events.map(withSeatsLeft) }, cache };
}

// Organizer dashboard: NOT cached. Low traffic, and organizers expect to see their own edits instantly.
export async function listMyEvents(userId, pageOpts) {
  const data = await paginate({ createdBy: userId }, { eventDate: -1 }, pageOpts);
  return { ...data, events: data.events.map(withSeatsLeft) };
}

export async function getEvent(id) {
  const { data, cache } = await cached(detailKey(id), CACHE_TTL_SECONDS, async () => {
    const event = await Event.findById(id).populate(ORGANIZER).lean();
    if (!event) throw new AppError(404, "EVENT_NOT_FOUND", "Event not found");
    return event;
  });
  return { data: withSeatsLeft(data), cache };
}

export async function createEvent(userId, data) {
  const event = await Event.create({ ...data, saleStartsAt: data.saleStartsAt ?? new Date(), createdBy: userId });
  await invalidateEventCache(event._id); // the new event must show up in the cached lists
  return withSeatsLeft(event.toJSON());
}

// Load the event and check that the caller owns it (admins can manage any event).
// Always reads Mongo, never the cache: write decisions must not be based on a stale copy.
async function findOwnedEvent(id, user) {
  const event = await Event.findById(id).lean();
  if (!event) throw new AppError(404, "EVENT_NOT_FOUND", "Event not found");
  if (user.role !== "admin" && String(event.createdBy) !== user.id) {
    throw new AppError(403, "FORBIDDEN", "You can only manage your own events");
  }
  return event;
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

  // D48: totalSeats may never drop below soldSeats.
  // The check is INSIDE the update filter, so check + write are one atomic step.
  // (Reading soldSeats first and then saving would race with a booking confirmed in between.)
  const filter = { _id: id };
  if (changes.totalSeats !== undefined) filter.soldSeats = { $lte: changes.totalSeats };

  const updated = await Event.findOneAndUpdate(filter, { $set: changes }, { returnDocument: "after", runValidators: true })
    .populate(ORGANIZER)
    .lean();
  if (!updated) {
    throw new AppError(409, "SEATS_BELOW_SOLD", "totalSeats can't be lower than seats already sold");
  }
  await invalidateEventCache(id);
  // Phase 5: also adjust the Redis seat counter by the change in totalSeats.
  return withSeatsLeft(updated);
}

export async function deleteEvent(id, user) {
  await findOwnedEvent(id, user);
  // D9: delete only if nothing is sold. Same atomic trick: the condition is part of the delete.
  const { deletedCount } = await Event.deleteOne({ _id: id, soldSeats: 0 });
  if (deletedCount === 0) {
    throw new AppError(409, "EVENT_HAS_BOOKINGS", "Events with confirmed bookings can't be deleted");
  }
  await invalidateEventCache(id);
  // Phase 5: also delete the event's Redis seat counter.
}
