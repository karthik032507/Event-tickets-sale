import { Router } from "express";
import { validate } from "../middleware/validate.js";
import { authenticate } from "../middleware/auth.js";
import { createHoldSchema, payHoldSchema } from "../validators/holds.validators.js";
import * as holds from "../controllers/holds.controller.js";

const router = Router();

// Every hold route needs a logged-in user. "Is this YOUR hold?" is checked in the service.
router.use(authenticate);

router.post("/", validate(createHoldSchema), holds.create);
router.get("/:id", holds.getOne); // time left: restores the countdown after a page refresh
router.delete("/:id", holds.cancel); // give the seats back early
router.post("/:id/pay", validate(payHoldSchema), holds.pay); // needs an Idempotency-Key header

export default router;
