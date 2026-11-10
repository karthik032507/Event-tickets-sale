import { Router } from "express";
import { validate } from "../middleware/validate.js";
import { authenticate } from "../middleware/auth.js";
import { registerSchema, loginSchema } from "../validators/auth.validators.js";
import { register, login, refresh, logout, me } from "../controllers/auth.controller.js";

const router = Router();

router.post("/register", validate(registerSchema), register);
router.post("/login", validate(loginSchema), login); // rate-limited in Phase 6
router.post("/refresh", refresh); // uses the httpOnly cookie, no access token needed
router.post("/logout", logout); // also cookie-based, so it works even after the access token expired
router.get("/me", authenticate, me);

export default router;
