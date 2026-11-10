// Creates the first admin (or promotes an existing account). Run: npm run seed:admin
import { z } from "zod";
import "../config/env.js";
import { connectDB, disconnectDB } from "../config/db.js";
import { User } from "../models/user.model.js";
import { hashPassword } from "../utils/password.js";
import { logger } from "../utils/logger.js";

const result = z
  .object({
    ADMIN_NAME: z.string().min(1),
    ADMIN_EMAIL: z.string().trim().toLowerCase().pipe(z.email()),
    ADMIN_PASSWORD: z.string().min(8).max(72),
  })
  .safeParse(process.env);

if (!result.success) {
  console.error("Set ADMIN_NAME, ADMIN_EMAIL and ADMIN_PASSWORD (8-72 chars) in backend/.env");
  process.exit(1);
}
const { ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD } = result.data;

await connectDB();

const existing = await User.findOne({ email: ADMIN_EMAIL });
if (existing) {
  existing.role = "admin";
  await existing.save();
  logger.info({ email: ADMIN_EMAIL }, "Existing user promoted to admin");
} else {
  await User.create({
    name: ADMIN_NAME,
    email: ADMIN_EMAIL,
    passwordHash: await hashPassword(ADMIN_PASSWORD),
    role: "admin",
  });
  logger.info({ email: ADMIN_EMAIL }, "Admin user created");
}

await disconnectDB();
