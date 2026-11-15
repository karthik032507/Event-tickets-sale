import { z } from "zod";
import { CATEGORIES } from "../models/event.model.js";

// z.coerce.date() turns the JSON string "2026-12-31T18:00:00Z" into a Date.
const date = z.coerce.date({ error: "Must be a valid date" });
const seats = z.number().int("Must be a whole number").min(1, "At least 1 seat").max(100_000, "At most 100000 seats");
// D43: whole rupees, integer only. 499.5 is rejected.
const price = z.number().int("Price must be whole rupees").min(0, "Price can't be negative").max(1_000_000);

const fields = {
  title: z.string().trim().min(1, "Title is required").max(150),
  category: z.enum(CATEGORIES).optional(), // missing = "other"
  description: z.string().trim().max(2000).optional(),
  venue: z.string().trim().min(1, "Venue is required").max(200),
  eventDate: date,
  saleStartsAt: date.optional(), // missing = sale opens now
  totalSeats: seats,
  price,
};

// D47: the event must be in the future and the sale must open before the event.
export const createEventSchema = z
  .object(fields)
  .refine((e) => e.eventDate > new Date(), { path: ["eventDate"], message: "Event date must be in the future" })
  .refine((e) => !e.saleStartsAt || e.saleStartsAt < e.eventDate, {
    path: ["saleStartsAt"],
    message: "Sale must start before the event",
  });

// PATCH: every field optional, but at least one must be sent.
// Date rules that need the stored event (e.g. only saleStartsAt sent) are checked in the service.
export const updateEventSchema = z
  .object(fields)
  .partial()
  .refine((e) => Object.keys(e).length > 0, { message: "Send at least one field to update" });

// D44 + D45 + D46: ?when=upcoming|past|all&page=1&limit=20 (max 50).
// Query values always arrive as strings, so numbers are coerced.
export const listEventsQuery = z.object({
  when: z.enum(["upcoming", "past", "all"]).default("upcoming"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50, "limit can be at most 50").default(20),
  category: z.enum(CATEGORIES).optional(),
  q: z.string().trim().min(1).max(60).optional(), // search in title / venue
});

export const pageQuery = listEventsQuery.pick({ page: true, limit: true });
