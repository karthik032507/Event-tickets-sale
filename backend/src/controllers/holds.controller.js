import * as holdsService from "../services/holds.service.js";
import { idempotencyKeySchema } from "../validators/holds.validators.js";
import { AppError } from "../utils/AppError.js";

export async function create(req, res) {
  res.status(201).json(await holdsService.createHold(req.user.id, req.body)); // { hold, seatsLeft }
}

export async function getOne(req, res) {
  res.json({ hold: await holdsService.getHold(req.user.id, req.params.id) });
}

export async function cancel(req, res) {
  await holdsService.cancelHold(req.user.id, req.params.id);
  res.status(204).end();
}

export async function pay(req, res) {
  const key = idempotencyKeySchema.safeParse(req.get("Idempotency-Key"));
  if (!key.success) {
    throw new AppError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send an Idempotency-Key header: a UUID, one per payment attempt");
  }
  const { booking, replayed } = await holdsService.payForHold({
    userId: req.user.id,
    holdId: req.params.id,
    idempotencyKey: key.data,
    simulateFailure: req.body.simulateFailure,
  });
  // Same key -> same response (201 + the same booking). The header tells the client it's a replay.
  if (replayed) res.set("Idempotent-Replayed", "true");
  res.status(201).json({ booking });
}
