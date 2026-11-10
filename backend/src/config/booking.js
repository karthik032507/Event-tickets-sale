import { env } from "./env.js";

// Every booking rule in one place.
export const HOLD_SECONDS = env.HOLD_TTL_SECONDS; // D11: how long seats stay reserved (5 min)
export const MAX_SEATS_PER_HOLD = 4; // D57: one person or bot can't lock a big chunk of the sale
export const SWEEP_EVERY_MS = 5_000; // D58: how often expired holds give their seats back
export const MOCK_PAYMENT_MS = 300; // D62: pretend payment provider delay
// A payment that hasn't finished after this long is treated as crashed (far longer than a real
// payment takes); the sweeper then checks MongoDB to decide what happened.
export const PAYMENT_GRACE_SECONDS = 60;
