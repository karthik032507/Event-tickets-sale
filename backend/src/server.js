import { env } from "./config/env.js";
import { logger } from "./utils/logger.js";
import { connectDB, disconnectDB } from "./config/db.js";
import { connectRedis, disconnectRedis } from "./config/redis.js";
import { app } from "./app.js";
import { startHoldSweeper, stopHoldSweeper } from "./jobs/holdSweeper.js";
import { emailQueue } from "./queues/emailQueue.js";
import { startEmailWorker } from "./jobs/emailWorker.js";

const SHUTDOWN_TIMEOUT_MS = 10_000; // D29

// Connect first, accept traffic second: never serve requests we can't handle.
await connectDB();
await connectRedis();

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, "API server listening");
});

// Behind Nginx, idle connections are reused. Node's default keep-alive (5 s) is SHORTER than Nginx's
// (30 s, see nginx/default.conf.template), so Node could close a connection at the very moment Nginx sends
// a request on it -> "connection reset" -> 502 (found by the oversell test: 1 POST in 500).
// Rule: the server behind a proxy keeps idle connections open LONGER than the proxy, so the proxy closes first.
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000; // must be above keepAliveTimeout

// Every 5 s: give back the seats of expired holds (D58).
startHoldSweeper();

// D112: on free hosting (no background-worker processes) the email worker runs inside the API.
// Default false: in Docker it's its own process (D76).
const emailWorker = env.RUN_WORKER_IN_API ? await startEmailWorker() : null;

let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return; // Ctrl+C pressed twice
  shuttingDown = true;
  logger.info({ signal }, "Shutdown started: no new connections, finishing in-flight requests");

  // Safety net: if something hangs, force exit after 10 s.
  setTimeout(() => {
    logger.error("Shutdown took too long, forcing exit");
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS).unref();

  stopHoldSweeper(); // no new sweeps; another instance (or the next start) catches up

  // Stop accepting new connections; the callback runs once in-flight requests are done.
  server.close(async () => {
    await emailWorker?.close(); // finish the email being sent, take no new ones
    await emailQueue.close(); // the queue's own Redis connection
    await disconnectDB();
    await disconnectRedis();
    logger.info("Shutdown complete");
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT")); // Ctrl+C
process.on("SIGTERM", () => shutdown("SIGTERM")); // docker stop

// A bug nobody caught: the process is in an unknown state, so log it and exit (Docker restarts it).
process.on("unhandledRejection", (err) => {
  logger.fatal({ err }, "Unhandled promise rejection");
  process.exit(1);
});
process.on("uncaughtException", (err) => {
  logger.fatal({ err }, "Uncaught exception");
  process.exit(1);
});
