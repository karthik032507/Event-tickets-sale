// The email worker: a SEPARATE process from the API (D76), same codebase. Run: npm run worker
// Slow or failing SMTP can never slow down a booking response, and the worker scales on its own.
import { Worker, UnrecoverableError } from "bullmq";
import { env } from "./config/env.js";
import { logger } from "./utils/logger.js";
import { connectDB, disconnectDB } from "./config/db.js";
import { Booking } from "./models/booking.model.js";
// populate("user") / populate("event") need these models registered IN THIS PROCESS.
// The API registers them through its routes; a separate worker must import them itself.
import "./models/user.model.js";
import "./models/event.model.js";
import { EMAIL_QUEUE } from "./queues/emailQueue.js";
import { createMailTransport, sendBookingConfirmation } from "./services/email.service.js";

const SHUTDOWN_TIMEOUT_MS = 10_000;

await connectDB();
await createMailTransport();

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

const worker = new Worker(EMAIL_QUEUE, processJob, {
  // Workers wait on Redis with blocking commands, so BullMQ requires maxRetriesPerRequest: null.
  connection: { host: env.REDIS_HOST, port: env.REDIS_PORT, maxRetriesPerRequest: null },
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

// Graceful shutdown: stop taking jobs, let the running ones finish (they'd be retried anyway), then exit.
let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "Worker shutting down");
  setTimeout(() => process.exit(1), SHUTDOWN_TIMEOUT_MS).unref();
  await worker.close();
  await disconnectDB();
  process.exit(0);
}
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
