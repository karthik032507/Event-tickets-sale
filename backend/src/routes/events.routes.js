import { Router } from "express";
import { validate } from "../middleware/validate.js";
import { authenticate, authorize } from "../middleware/auth.js";
import { createEventSchema, updateEventSchema, listEventsQuery, pageQuery } from "../validators/events.validators.js";
import * as events from "../controllers/events.controller.js";
import * as bookings from "../controllers/bookings.controller.js";

const router = Router();
const canManage = [authenticate, authorize("organizer", "admin")];

// Public
router.get("/", validate(listEventsQuery, "query"), events.list);

// /mine MUST come before /:id, or Express would treat "mine" as an event id.
router.get("/mine", ...canManage, validate(pageQuery, "query"), events.mine);

router.get("/:id", events.getOne);

// Organizer/admin. Ownership ("is this YOUR event?") is checked in the service, because it needs the event from the DB.
router.post("/", ...canManage, validate(createEventSchema), events.create);
router.patch("/:id", ...canManage, validate(updateEventSchema), events.update);
router.delete("/:id", ...canManage, events.remove);
router.get("/:id/bookings", ...canManage, validate(pageQuery, "query"), bookings.forEvent);

export default router;
