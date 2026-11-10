import { Router } from "express";
import { validate } from "../middleware/validate.js";
import { authenticate, authorize } from "../middleware/auth.js";
import { rateLimit } from "../middleware/rateLimit.js";
import { env } from "../config/env.js";
import { createEventSchema, updateEventSchema, listEventsQuery, pageQuery } from "../validators/events.validators.js";
import * as events from "../controllers/events.controller.js";
import * as bookings from "../controllers/bookings.controller.js";

const router = Router();
const canManage = [authenticate, authorize("organizer", "admin")];

// D68: public reads, per IP. Generous for humans (2 per second), stops scrapers from forcing cache misses.
const readLimit = rateLimit({ name: "events-read", limit: env.READ_LIMIT_PER_MIN, windowSec: 60 });

// Public
router.get("/", readLimit, validate(listEventsQuery, "query"), events.list);

// /mine MUST come before /:id, or Express would treat "mine" as an event id.
router.get("/mine", ...canManage, validate(pageQuery, "query"), events.mine);

router.get("/:id", readLimit, events.getOne);

// Organizer/admin. Ownership ("is this YOUR event?") is checked in the service, because it needs the event from the DB.
router.post("/", ...canManage, validate(createEventSchema), events.create);
router.patch("/:id", ...canManage, validate(updateEventSchema), events.update);
router.delete("/:id", ...canManage, events.remove);
router.get("/:id/bookings", ...canManage, validate(pageQuery, "query"), bookings.forEvent);

export default router;
