import { Booking } from "../models/booking.model.js";
import { findOwnedEvent } from "./events.service.js";
import { paginate } from "../utils/paginate.js";

// GET /bookings/mine: newest first, with the event's basic details.
export async function listMyBookings(userId, pageOpts) {
  const { items, ...meta } = await paginate(Booking, { user: userId }, {
    sort: { createdAt: -1 },
    populate: { path: "event", select: "title venue eventDate" },
    ...pageOpts,
  });
  return { bookings: items, ...meta };
}

// GET /events/:id/bookings: who booked this event. Only its organizer or an admin.
export async function listEventBookings(eventId, user, pageOpts) {
  await findOwnedEvent(eventId, user); // 404 / 403
  const { items, ...meta } = await paginate(Booking, { event: eventId }, {
    sort: { createdAt: -1 },
    populate: { path: "user", select: "name email" },
    ...pageOpts,
  });
  return { bookings: items, ...meta };
}
