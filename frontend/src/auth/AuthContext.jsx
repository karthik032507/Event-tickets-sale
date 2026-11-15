import { createContext, useContext, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, refreshSession, setAccessToken, whenSessionLost } from "../api/client.js";

const AuthContext = createContext(null);

// Who is logged in. The access token itself stays inside api/client.js (memory only).
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false); // false until we know whether a session exists
  const queryClient = useQueryClient();

  useEffect(() => {
    // Page load / refresh: memory is empty, but the httpOnly cookie may still hold a valid refresh
    // token. One call restores the session without asking for the password again.
    refreshSession().then((session) => {
      setUser(session?.user ?? null);
      setReady(true);
    });
    whenSessionLost(() => setUser(null)); // the refresh token itself expired or was revoked
  }, []);

  async function login(email, password) {
    const { accessToken, user } = await api("/auth/login", { method: "POST", body: { email, password } });
    setAccessToken(accessToken);
    setUser(user);
  }

  async function register(name, email, password) {
    await api("/auth/register", { method: "POST", body: { name, email, password } });
    await login(email, password);
  }

  async function logout() {
    await api("/auth/logout", { method: "POST" }).catch(() => {});
    setAccessToken(null);
    setUser(null);
    queryClient.clear(); // never show the previous user's bookings to the next one
  }

  return <AuthContext.Provider value={{ user, ready, login, register, logout }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
