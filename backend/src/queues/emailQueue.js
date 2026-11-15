import { Queue } from "bullmq";
import { env } from "../config/env.js";
import { logger } from "../utils/logger.js";

export const EMAIL_QUEUE = "emails"; // Redis keys: bull:emails:*

// BullMQ opens its own Redis connection. enableOfflineQueue: false = if Redis is down, add() fails
// at once instead of waiting, so a payment response never hangs on the email (D75).
export const emailQueue = new Queue(EMAIL_QUEUE, {
  connection: { host: env.REDIS_HOST, port: env.REDIS_PORT, enableOfflineQueue: false },
  defaultJobOptions: {
    attempts: 5, // D77: SMTP providers flake; 1 try + 4 retries
    backoff: { type: "exponential", delay: 2_000 }, // waits 2 s, 4 s, 8 s, 16 s between tries
    removeOnComplete: { age: 24 * 3600, count: 1000 }, // keep a day of history, then Redis cleans up
    removeOnFail: { age: 7 * 24 * 3600 }, // failed jobs stay a week for inspection / retry
  },
});

// Called AFTER the booking transaction committed (D75): a job for a rolled-back booking would email a ghost.
// jobId = bookingId (D78): BullMQ ignores a second job with the same id, so a retry never queues two emails.
// Never throws: the booking is already saved and paid for, the email must not turn that into an error.
// If this fails (Redis down, or the process dies right here), `npm run email:requeue` finds it later.
export async function enqueueBookingEmail(bookingId) {
  const id = String(bookingId);
  try {
    await emailQueue.add("booking-confirmation", { bookingId: id }, { jobId: id });
  } catch (err) {
    logger.error({ bookingId: id, reason: err.message }, "Could not queue the confirmation email");
  }
}
