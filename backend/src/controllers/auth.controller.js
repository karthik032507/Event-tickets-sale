import { env } from "../config/env.js";
import * as authService from "../services/auth.service.js";
import { REFRESH_TOKEN_TTL_SECONDS } from "../services/auth.service.js";

const COOKIE_NAME = "refreshToken";

// D35: refresh token lives in an httpOnly cookie, the access token goes in the JSON body (kept in memory by the frontend).
const cookieOptions = {
  httpOnly: true, // page JavaScript can't read it -> XSS can't steal it
  secure: env.COOKIE_SECURE, // HTTPS only when true
  sameSite: "strict", // not sent on requests started by other sites -> blocks CSRF
  path: "/api/v1/auth", // only sent to auth routes
  maxAge: REFRESH_TOKEN_TTL_SECONDS * 1000,
};

export async function register(req, res) {
  const user = await authService.register(req.body);
  res.status(201).json({ user });
}

export async function login(req, res) {
  const { user, accessToken, refreshToken } = await authService.login(req.body);
  res.cookie(COOKIE_NAME, refreshToken, cookieOptions);
  res.json({ accessToken, user });
}

export async function refresh(req, res) {
  const { user, accessToken, refreshToken } = await authService.refresh(req.cookies[COOKIE_NAME]);
  res.cookie(COOKIE_NAME, refreshToken, cookieOptions);
  res.json({ accessToken, user });
}

export async function logout(req, res) {
  await authService.logout(req.cookies[COOKIE_NAME]);
  res.clearCookie(COOKIE_NAME, cookieOptions);
  res.status(204).end();
}

export async function me(req, res) {
  const user = await authService.getUserById(req.user.id);
  res.json({ user });
}
