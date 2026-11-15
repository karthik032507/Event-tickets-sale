import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { Event } from "../models/event.model.js";
import { Booking } from "../models/booking.model.js";
import * as holdStore from "../redis/holdStore.js";
import * as payments from "./payment.service.js";
import { loadEvent } from "./events.service.js";
import { enqueueBookingEmail } from "../queues/emailQueue.js";
import { HOLD_SECONDS } from "../config/booking.js";
import { AppError } from "../utils/AppError.js";
import { logger } from "../utils/logger.js";
import { singleFlight } from "../utils/singleFlight.js";

// At sale start hundreds of requests find the counter missing at once: only one of them reads MongoDB.
const rebuildOnce = singleFlight();

// Someone else's hold gets the same answer as a missing one: don't reveal which holds exist.
const holdNotFound = () =>
  new AppError(404, "HOLD_NOT_FOUND", "Hold not found: it expired, was cancelled or was already paid");

// What the client sees. "expired" = time is up, the sweeper releases it within 5 s.
function present(hold) {
  const msLeft = hold.expiresAt - Date.now();
  return {
    id: hold.id,
    eventId: hold.eventId,
    quantity: hold.quantity,
    unitPrice: hold.unitPrice, // locked when the seats were held
    totalAmount: hold.quantity * hold.unitPrice,
    status: hold.status === "held" && msLeft <= 0 ? "expired" : hold.status,
    expiresAt: new Date(hold.expiresAt),
    secondsLeft: Math.max(0, Math.ceil(msLeft / 1000)), // the frontend's countdown
  };
}

// POST /holds: reserve seats for 5 minutes.
export async function createHold(userId, { eventId, quantity }) {
  // The cached event is fine here: we read only dates and price, never seat numbers.
  const { data: event } = await loadEvent(eventId);
  const now = Date.now();
  if (new Date(event.saleStartsAt) > now) {
    throw new AppError(409, "SALE_NOT_STARTED", "The sale for this event hasn't started yet", {
      saleStartsAt: event.saleStartsAt,
    });
  }
  if (new Date(event.eventDate) <= now) {
    throw new AppError(409, "EVENT_ENDED", "This event has already taken place");
  }

  const hold = { holdId: randomUUID(), userId, eventId, quantity, unitPrice: event.price, holdMs: HOLD_SECONDS * 1000 };
  let attempt = await holdStore.createHold(hold);
  if (attempt.result === "NO_COUNTER") {
    await rebuildOnce(eventId, () => rebuildCounter(eventId));
    attempt = await holdStore.createHold(hold);
  }

  switch (attempt.result) {
    case "OK":
      return {
        hold: present({ ...hold, id: hold.holdId, status: "held", expiresAt: attempt.expiresAt }),
        seatsLeft: attempt.value,
      };
    case "HOLD_EXISTS":
      throw new AppError(409, "HOLD_EXISTS", "You already have an active hold for this event", { holdId: attempt.value });
    case "NOT_ENOUGH_SEATS":
      if (attempt.value === 0) throw new AppError(409, "SOLD_OUT", "Sold out");
      throw new AppError(409, "NOT_ENOUGH_SEATS", `Only ${attempt.value} seat(s) left`, { seatsLeft: attempt.value });
    default:
      throw new Error(`Unexpected createHold result: ${attempt.result}`);
  }
}

// D63: no counter (first hold for this event, or Redis restarted and lost it).
// Rebuild it from MongoDB, the source of truth. Never from the cache: a cached soldSeats can be 60 s old.
async function rebuildCounter(eventId) {
  const event = await Event.findById(eventId, "totalSeats soldSeats").lean();
  if (!event) throw new AppError(404, "EVENT_NOT_FOUND", "Event not found");
  const seats = event.totalSeats - event.soldSeats;
  if ((await holdStore.initCounter(eventId, seats)) === "OK") {
    logger.info({ eventId, seats }, "Seat counter built from MongoDB");
  }
}

export async function getHold(userId, holdId) {
  const hold = await holdStore.getHold(holdId);
  if (!hold || hold.userId !== userId) throw holdNotFound();
  return present(hold);
}

// DELETE /holds/:id: the user gives the seats back early.
export async function cancelHold(userId, holdId) {
  const hold = await holdStore.getHold(holdId);
  if (!hold || hold.userId !== userId) throw holdNotFound();
  const result = await holdStore.endHold(holdId, "held", true);
  if (result === "paying") throw new AppError(409, "PAYMENT_IN_PROGRESS", "This hold is being paid for right now");
  if (result !== "OK") throw holdNotFound(); // released or paid in the meantime
}

// POST /holds/:id/pay. The order matters (D59): claim in Redis -> charge -> MongoDB -> delete the hold.
export async function payForHold({ userId, holdId, idempotencyKey, simulateFailure }) {
  // 1. This key was used before: return the booking it created, don't charge again (D61).
  const previous = await Booking.findOne({ user: userId, idempotencyKey }).lean();
  if (previous) {
    if (previous.holdId !== holdId) {
      throw new AppError(422, "IDEMPOTENCY_KEY_REUSED", "This Idempotency-Key was already used for a different hold");
    }
    return { booking: previous, replayed: true };
  }

  // 2. Claim the hold. From here on the sweeper can't release these seats.
  const claim = await holdStore.claimHold(holdId, userId);
  if (claim.result === "PAYING") {
    // Typically a double-click: the first request is still paying. Retrying with the same key returns its booking.
    throw new AppError(409, "PAYMENT_IN_PROGRESS", "A payment for this hold is already in progress, retry in a moment");
  }
  if (claim.result === "EXPIRED") throw new AppError(410, "HOLD_EXPIRED", "Your hold expired and the seats were released");
  if (claim.result === "NOT_FOUND") {
    const booking = await Booking.exists({ user: userId, holdId });
    if (booking) {
      throw new AppError(409, "HOLD_ALREADY_PAID", "This hold has already been paid for", { bookingId: booking._id });
    }
    throw holdNotFound();
  }
  const { eventId, quantity, unitPrice } = claim;
  const totalAmount = quantity * unitPrice;

  // 3. Charge. Declined -> back to "held", so the user can try again before the hold runs out.
  let payment;
  try {
    payment = await payments.charge({ amount: totalAmount, idempotencyKey, simulateFailure });
  } catch (err) {
    await putBack(holdId);
    throw err;
  }

  // 4. Booking + soldSeats in one transaction: both are saved or neither (D60).
  let booking;
  try {
    booking = await saveBooking({ userId, holdId, eventId, quantity, totalAmount, idempotencyKey, paymentId: payment.id });
  } catch (err) {
    await payments.refund(payment.id);
    if (err.code === "SEATS_UNAVAILABLE") {
      // MongoDB says these seats don't exist: never sell them, and don't give them back to Redis either.
      logger.error({ eventId, holdId }, "Redis seat counter was ahead of MongoDB, payment refunded");
      await holdStore.endHold(holdId, "paying", false).catch(() => {});
      throw err;
    }
    await putBack(holdId); // e.g. MongoDB briefly unreachable: the user can retry
    if (err.code === 11000) {
      // Same key used for two different holds at the same moment: the unique index stopped the second one.
      throw new AppError(422, "IDEMPOTENCY_KEY_REUSED", "This Idempotency-Key was already used for a different hold");
    }
    throw err;
  }

  // 5. Done: delete the hold. Its seats are sold now, so they are NOT given back.
  // If this fails, the sweeper later finds the stuck "paying" hold, sees the booking and cleans up.
  await holdStore.endHold(holdId, "paying", false).catch((err) => {
    logger.warn({ holdId, reason: err.message }, "Hold cleanup failed, the sweeper will finish it");
  });

  // 6. Confirmation email: queued only now that the booking is committed (D75). The worker sends it;
  // this request doesn't wait for SMTP. Replays (step 1) return early, so they never queue a second one.
  await enqueueBookingEmail(booking._id);
  return { booking: booking.toJSON(), replayed: false };
}

// The payment didn't go through: the hold goes back to "held".
// If even that fails, the sweeper treats it as a stuck payment after 60 s and returns the seats.
async function putBack(holdId) {
  await holdStore.restoreHold(holdId).catch((err) => {
    logger.warn({ holdId, reason: err.message }, "Could not restore the hold, the sweeper will release it");
  });
}

// D60: both writes or neither. MongoDB allows this only on a replica set (see docker-compose.dev.yml).
async function saveBooking({ userId, holdId, eventId, quantity, totalAmount, idempotencyKey, paymentId }) {
  let booking;
  // Every payment for an event updates that ONE event document (a "hot" document). When two do it at
  // the same time, MongoDB rejects one with a "write conflict" and the driver retries it (with backoff).
  await mongoose.connection.transaction(async (session) => {
    // Final guard: even if Redis were wrong (e.g. after a crash), MongoDB never sells more than totalSeats.
    // Same "condition inside the write" idea as the totalSeats check in events.service.js.
    // Done first: a write conflict is then detected before any other work in this attempt.
    const sold = await Event.updateOne(
      { _id: eventId, $expr: { $lte: [{ $add: ["$soldSeats", quantity] }, "$totalSeats"] } },
      { $inc: { soldSeats: quantity } },
      { session },
    );
    if (sold.modifiedCount === 0) {
      throw new AppError(409, "SEATS_UNAVAILABLE", "Sorry, these seats are no longer available. Your payment was refunded.");
    }
    [booking] = await Booking.create(
      [{ user: userId, event: eventId, holdId, quantity, totalAmount, idempotencyKey, paymentId }],
      { session },
    );
  });
  return booking;
}
