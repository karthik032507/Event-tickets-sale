import { z } from "zod";
import { MAX_SEATS_PER_HOLD } from "../config/booking.js";

// POST /holds
export const createHoldSchema = z.object({
  eventId: z.string().regex(/^[0-9a-f]{24}$/i, "Must be a valid event id"),
  quantity: z
    .number()
    .int("Must be a whole number")
    .min(1, "At least 1 seat")
    .max(MAX_SEATS_PER_HOLD, `At most ${MAX_SEATS_PER_HOLD} seats per hold`), // D57
});

// POST /holds/:id/pay. simulateFailure demos the "payment declined" path (D62).
export const payHoldSchema = z.object({
  simulateFailure: z.boolean().default(false),
});

// D61: the client creates one UUID per payment attempt and sends the SAME one on every retry of it.
export const idempotencyKeySchema = z.uuid();
