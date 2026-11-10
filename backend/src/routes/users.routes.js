import { Router } from "express";
import { validate } from "../middleware/validate.js";
import { authenticate, authorize } from "../middleware/auth.js";
import { roleSchema } from "../validators/users.validators.js";
import { updateRole } from "../controllers/users.controller.js";

const router = Router();

// Middleware chain: who are you? -> are you admin? -> is the body valid? -> do it
router.patch("/:id/role", authenticate, authorize("admin"), validate(roleSchema), updateRole);

export default router;
