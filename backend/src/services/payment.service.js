import { randomUUID } from "node:crypto";
import { MOCK_PAYMENT_MS } from "../config/booking.js";
import { AppError } from "../utils/AppError.js";
import { logger } from "../utils/logger.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Mock payment provider (D62). A real one (Stripe, Razorpay) would also receive the idempotency key,
// so a retried charge isn't charged twice on their side either.
export async function charge({ amount, idempotencyKey, simulateFailure }) {
  await sleep(MOCK_PAYMENT_MS); // the "network call" to the provider
  if (simulateFailure) {
    throw new AppError(402, "PAYMENT_FAILED", "Payment declined (simulated). Your seats are still held, you can try again.");
  }
  const id = `pay_${randomUUID()}`;
  logger.info({ paymentId: id, amount, idempotencyKey }, "Payment captured (mock)");
  return { id };
}

export async function refund(paymentId) {
  logger.warn({ paymentId }, "Payment refunded (mock)");
}
