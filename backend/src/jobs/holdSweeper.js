import { Booking } from "../models/booking.model.js";
import * as holdStore from "../redis/holdStore.js";
import { SWEEP_EVERY_MS } from "../config/booking.js";
import { logger } from "../utils/logger.js";

const BATCH_SIZE = 100;
const MAX_BATCHES_PER_RUN = 10;
const STUCK_RETRY_MS = 30_000;

let timer;
let stopped = false;

// D58: give back the seats of holds whose time is up.
// Every API instance runs this every 5 s. endHold checks the status and deletes in one atomic step,
// so each hold is released exactly once, however many servers sweep at the same moment.
// If all servers were down for a while, the first run afterwards catches up on every missed hold.
async function sweep() {
  let released = 0;
  for (let batch = 0; batch < MAX_BATCHES_PER_RUN; batch++) {
    const due = await holdStore.dueHolds(BATCH_SIZE);
    // Sent together, so they travel to Redis back-to-back instead of one round trip each.
    const results = await Promise.all(due.map((holdId) => holdStore.endHold(holdId, "held", true)));
    released += results.filter((r) => r === "OK").length;

    // Still "paying" after its payment deadline: the server handling that payment probably crashed.
    for (const [i, holdId] of due.entries()) {
      if (results[i] === "paying") await resolveStuckPayment(holdId);
    }
    if (due.length < BATCH_SIZE) break;
  }
  if (released > 0) logger.info({ released }, "Released expired holds");
}

// Did that payment reach MongoDB? Booking found -> the seats are sold, just delete the hold.
// No booking -> the payment never completed: give the seats back.
async function resolveStuckPayment(holdId) {
  try {
    const paid = Boolean(await Booking.exists({ holdId }));
    await holdStore.endHold(holdId, "paying", !paid);
    logger.warn({ holdId, paid }, "Resolved a stuck payment");
  } catch (err) {
    // e.g. MongoDB unreachable: look again later, without blocking the other expired holds.
    logger.error({ holdId, reason: err.message }, "Could not resolve a stuck payment, retrying later");
    await holdStore.retryLater(holdId, STUCK_RETRY_MS).catch(() => {});
  }
}

export function startHoldSweeper() {
  stopped = false;
  const run = async () => {
    try {
      await sweep();
    } catch (err) {
      logger.warn({ reason: err.message }, "Hold sweep failed, will retry");
    }
    // The next run is scheduled only after this one has finished, so runs never overlap.
    if (!stopped) timer = setTimeout(run, SWEEP_EVERY_MS);
  };
  timer = setTimeout(run, SWEEP_EVERY_MS);
}

export function stopHoldSweeper() {
  stopped = true;
  clearTimeout(timer);
}
