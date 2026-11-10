import { Router } from "express";
import { validate } from "../middleware/validate.js";
import { authenticate } from "../middleware/auth.js";
import { pageQuery } from "../validators/events.validators.js";
import * as bookings from "../controllers/bookings.controller.js";

const router = Router();

// Bookings are created by POST /holds/:id/pay. An organizer's view of one event is GET /events/:id/bookings.
router.get("/mine", authenticate, validate(pageQuery, "query"), bookings.mine);

export default router;
