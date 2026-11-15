import mongoose from "mongoose";

// D7: a Booking is created only when a payment succeeds. Holds live only in Redis.
const bookingSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    event: { type: mongoose.Schema.Types.ObjectId, ref: "Event", required: true },
    holdId: { type: String, required: true }, // the Redis hold this booking came from
    quantity: { type: Number, required: true, min: 1 },
    // Price locked when the seats were held x quantity, whole rupees (D43).
    // If the organizer changes the price later, this booking keeps what the user actually paid.
    totalAmount: { type: Number, required: true, min: 0 },
    idempotencyKey: { type: String, required: true }, // D61
    paymentId: { type: String, required: true }, // from the (mock) payment provider
    // Set by the email worker after the confirmation went out. Lets a retry or a re-queue skip a
    // booking that was already emailed (D78), long after BullMQ has deleted the finished job.
    confirmationSentAt: { type: Date, default: null },
  },
  // The booking itself is never edited (only confirmationSentAt is filled in later): no updatedAt, no __v.
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

bookingSchema.index({ user: 1, createdAt: -1 }); // "My bookings", newest first
bookingSchema.index({ event: 1, createdAt: -1 }); // organizer: bookings for one event
// D61: the database itself refuses a second booking for the same payment attempt...
bookingSchema.index({ user: 1, idempotencyKey: 1 }, { unique: true });
// ...and a second booking for the same hold.
bookingSchema.index({ holdId: 1 }, { unique: true });

export const Booking = mongoose.model("Booking", bookingSchema);
