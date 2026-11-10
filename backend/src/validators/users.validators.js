import { z } from "zod";
import { ROLES } from "../models/user.model.js";

export const roleSchema = z.object({
  role: z.enum(ROLES),
});
