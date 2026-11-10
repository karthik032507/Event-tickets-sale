import { Router } from "express";
import { validate } from "../middleware/validate.js";
import { authenticate } from "../middleware/auth.js";
import { rateLimit, byIp } from "../middleware/rateLimit.js";
import { registerSchema, loginSchema } from "../validators/auth.validators.js";
import { register, login, refresh, logout, me } from "../controllers/auth.controller.js";

const router = Router();

// D68. Login is limited twice: per IP (one attacker, many accounts) and per email
// (many IPs, one account = credential stuffing). The email limit runs after validation, so it's normalized.
const loginByIp = rateLimit({ name: "login", limit: 5, windowSec: 60, keyBy: byIp });
const loginByEmail = rateLimit({ name: "login-email", limit: 5, windowSec: 15 * 60, keyBy: (req) => `email:${req.body.email}` });
const registerByIp = rateLimit({ name: "register", limit: 5, windowSec: 10 * 60, keyBy: byIp });

router.post("/register", registerByIp, validate(registerSchema), register);
router.post("/login", loginByIp, validate(loginSchema), loginByEmail, login);
router.post("/refresh", refresh); // uses the httpOnly cookie, no access token needed
router.post("/logout", logout); // also cookie-based, so it works even after the access token expired
router.get("/me", authenticate, me);

export default router;
