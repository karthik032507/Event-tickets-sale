// Repair job (D75): finds paid bookings whose confirmation email never went out and queues them again.
// Covers the gap "booking committed, then the process died before queue.add()" and jobs that used up
// their retries. Safe to run any time: jobId = bookingId, and the worker skips bookings already emailed.
// Run: npm run email:requeue
import { connectDB, disconnectDB } from "../config/db.js";
import { Booking } from "../models/booking.model.js";
import { emailQueue, enqueueBookingEmail } from "../queues/emailQueue.js";
import { logger } from "../utils/logger.js";

const GRACE_MS = 2 * 60 * 1000; // younger bookings may still be on their way through the queue

await connectDB();
const pending = await Booking.find(
  { confirmationSentAt: null, createdAt: { $lt: new Date(Date.now() - GRACE_MS) } },
  "_id",
).lean();

let queued = 0;
let retried = 0;
for (const { _id } of pending) {
  const job = await emailQueue.getJob(String(_id));
  if (!job) {
    await enqueueBookingEmail(_id); // never queued, or its record was already cleaned up
    queued++;
  } else if (await job.isFailed()) {
    await job.retry(); // used up its attempts: give it a fresh set
    retried++;
  } // otherwise it's waiting / delayed / running: leave it alone
}
logger.info({ found: pending.length, queued, retried }, "Email requeue done");

await emailQueue.close();
await disconnectDB();
