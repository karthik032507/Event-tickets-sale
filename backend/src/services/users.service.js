import { User } from "../models/user.model.js";
import { AppError } from "../utils/AppError.js";

// Admin promotes/demotes a user (D38).
export async function setRole(actorId, targetId, role) {
  // Stops an admin from demoting themselves and leaving the system with no admin.
  if (actorId === targetId) {
    throw new AppError(400, "CANNOT_CHANGE_OWN_ROLE", "You cannot change your own role");
  }
  const user = await User.findById(targetId);
  if (!user) throw new AppError(404, "USER_NOT_FOUND", "User not found");

  user.role = role;
  await user.save();
  // Note: the user's current access token still carries the old role until it expires (max 15 min).
  return user;
}
