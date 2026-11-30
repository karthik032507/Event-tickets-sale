import { Worker, UnrecoverableError } from "bullmq";
import { redisConnection } from "../config/redis.js";
import { logger } from "../utils/logger.js";
import { Booking } from "../models/booking.model.js";
// populate("user") / populate("event") need these models registered IN THIS PROCESS.
// The API registers them through its routes; a separate worker must import them itself.
import "../models/user.model.js";
import "../models/event.model.js";
import { EMAIL_QUEUE } from "../queues/emailQueue.js";
import { createMailTransport, sendBookingConfirmation } from "../services/email.service.js";

// One job = one confirmation email. Throwing = BullMQ retries it with backoff (D77).
async function processJob(job) {
  const booking = await Booking.findById(job.data.bookingId)
    .populate("user", "name email")
    .populate("event", "title venue eventDate")
    .lean();
  // Retrying can't make a missing booking appear: fail at once, no retries.
  if (!booking) throw new UnrecoverableError("Booking not found");
  // D78: already emailed (a re-queue, or a retry after the send succeeded) -> don't send twice.
  if (booking.confirmationSentAt) return { skipped: "already sent" };

  const result = await sendBookingConfirmation(booking);
  // Delivery is "at least once": a crash between send and this update means one duplicate email, never a lost one.
  await Booking.updateOne({ _id: booking._id, confirmationSentAt: null }, { $set: { confirmationSentAt: new Date() } });
  return result;
}

// Starts consuming the email queue. Used by src/worker.js (its own process, the default, D76) and by
// server.js when RUN_WORKER_IN_API=true (free hosting without background workers, D112).
// MongoDB must already be connected. Returns the Worker; call worker.close() on shutdown.
export async function startEmailWorker() {
  await createMailTransport();
  const worker = new Worker(EMAIL_QUEUE, processJob, {
    // Workers wait on Redis with blocking commands, so BullMQ requires maxRetriesPerRequest: null.
    connection: { ...redisConnection, maxRetriesPerRequest: null },
    concurrency: 5, // up to 5 emails in flight at once
  });
  worker.on("completed", (job, result) => {
    logger.info({ jobId: job.id, attempt: job.attemptsMade, ...result }, "Confirmation email done");
  });
  worker.on("failed", (job, err) => {
    const willRetry = job && job.attemptsMade < job.opts.attempts && !(err instanceof UnrecoverableError);
    logger.warn({ jobId: job?.id, attempt: job?.attemptsMade, willRetry, reason: err.message }, "Confirmation email failed");
  });
  worker.on("error", (err) => logger.error({ reason: err.message }, "Worker error"));
  logger.info({ queue: EMAIL_QUEUE, concurrency: 5 }, "Email worker started");
  return worker;
}
