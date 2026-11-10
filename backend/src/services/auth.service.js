import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { redis } from "../config/redis.js";
import { User } from "../models/user.model.js";
import { AppError } from "../utils/AppError.js";
import { hashPassword, verifyPassword, DUMMY_HASH } from "../utils/password.js";

export const ACCESS_TOKEN_TTL = "15m"; // D33
export const REFRESH_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60; // D34: 7 days

const refreshKey = (userId, tokenId) => `refresh:${userId}:${tokenId}`;
const sessionExpired = () => new AppError(401, "INVALID_REFRESH_TOKEN", "Session expired, please log in again");

export async function register({ name, email, password }) {
  const passwordHash = await hashPassword(password);
  try {
    return await User.create({ name, email, passwordHash });
  } catch (err) {
    // No "does it exist?" pre-check: two parallel sign-ups could both pass it.
    // The unique index is the real guard (same lesson as idempotency).
    if (err.code === 11000) throw new AppError(409, "EMAIL_TAKEN", "An account with this email already exists");
    throw err;
  }
}

export async function login({ email, password }) {
  const user = await User.findOne({ email }).select("+passwordHash");
  // Always run bcrypt, even for unknown emails, so response time doesn't reveal which emails exist.
  const passwordOk = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !passwordOk) {
    throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password"); // same message for both (D40)
  }
  return { user, ...(await issueTokens(user)) };
}

// Rotation (D36): the old refresh token is deleted and a brand new pair is issued.
export async function refresh(refreshToken) {
  if (!refreshToken) throw sessionExpired();

  let payload;
  try {
    payload = jwt.verify(refreshToken, env.JWT_REFRESH_SECRET, { algorithms: ["HS256"] });
  } catch {
    throw sessionExpired();
  }

  // DEL is atomic and returns how many keys it removed: if two requests race with the same token,
  // only one gets 1. A 0 means the token was already used, logged out, or expired.
  const removed = await redis.del(refreshKey(payload.sub, payload.jti));
  if (removed === 0) throw sessionExpired();

  const user = await User.findById(payload.sub); // fresh role, and the user may have been removed
  if (!user) throw sessionExpired();
  return { user, ...(await issueTokens(user)) };
}

// Logout = delete this device's refresh token (D42). Always succeeds, even if the token is already invalid.
export async function logout(refreshToken) {
  if (!refreshToken) return;
  let payload;
  try {
    payload = jwt.verify(refreshToken, env.JWT_REFRESH_SECRET, { algorithms: ["HS256"] });
  } catch {
    return; // invalid or expired: nothing to delete
  }
  await redis.del(refreshKey(payload.sub, payload.jti));
}

export async function getUserById(id) {
  const user = await User.findById(id);
  if (!user) throw new AppError(404, "USER_NOT_FOUND", "User not found");
  return user;
}

// Exported so the oversell test can give its 500 test users tokens without logging each one in.
export function signAccessToken(user) {
  return jwt.sign({ role: user.role }, env.JWT_ACCESS_SECRET, {
    subject: user._id.toString(),
    expiresIn: ACCESS_TOKEN_TTL,
  });
}

async function issueTokens(user) {
  const userId = user._id.toString();
  const accessToken = signAccessToken(user);

  const tokenId = crypto.randomUUID(); // "jti": identifies this one refresh token
  const refreshToken = jwt.sign({}, env.JWT_REFRESH_SECRET, {
    subject: userId,
    jwtid: tokenId,
    expiresIn: REFRESH_TOKEN_TTL_SECONDS,
  });
  // Server-side record of a valid session. TTL = token lifetime, so Redis cleans it up by itself.
  await redis.set(refreshKey(userId, tokenId), "1", "EX", REFRESH_TOKEN_TTL_SECONDS);

  return { accessToken, refreshToken };
}
