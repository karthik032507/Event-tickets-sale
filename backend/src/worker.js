// The email worker: a SEPARATE process from the API (D76), same codebase. Run: npm run worker
// Slow or failing SMTP can never slow down a booking response, and the worker scales on its own.
// (On free hosting without background workers, RUN_WORKER_IN_API=true runs the same code inside the API.)
import { logger } from "./utils/logger.js";
import { connectDB, disconnectDB } from "./config/db.js";
import { startEmailWorker } from "./jobs/emailWorker.js";

const SHUTDOWN_TIMEOUT_MS = 10_000;

await connectDB();
const worker = await startEmailWorker();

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
