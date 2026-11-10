import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { AppError } from "../utils/AppError.js";

// Authentication: "who are you?" Reads "Authorization: Bearer <accessToken>" and sets req.user.
export function authenticate(req, res, next) {
  const [scheme, token] = (req.headers.authorization ?? "").split(" ");
  if (scheme !== "Bearer" || !token) {
    throw new AppError(401, "UNAUTHENTICATED", "Login required");
  }

  let payload;
  try {
    // Signature check only, no DB lookup: this is what makes access tokens fast.
    payload = jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: ["HS256"] });
  } catch (err) {
    // A distinct code lets the frontend know it should call /auth/refresh and retry.
    if (err.name === "TokenExpiredError") throw new AppError(401, "TOKEN_EXPIRED", "Access token expired");
    throw new AppError(401, "INVALID_TOKEN", "Invalid access token");
  }

  req.user = { id: payload.sub, role: payload.role };
  next(); // outside the try, so errors from later handlers aren't mistaken for token errors
}

// Authorization: "are you allowed?" Use after authenticate: authorize("organizer", "admin").
export const authorize =
  (...roles) =>
  (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      throw new AppError(403, "FORBIDDEN", "You don't have permission for this action");
    }
    next();
  };
