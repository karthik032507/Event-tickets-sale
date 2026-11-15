// One place that talks to the API: adds the access token, refreshes it when it expires,
// and turns error responses into ApiError objects with the backend's machine-readable code.

// D84: the access token lives only in memory (a JS variable). XSS can't read it from storage,
// and the refresh token sits in an httpOnly cookie that JavaScript can't read at all.
let accessToken = null;
let onSessionLost = () => {};

export const setAccessToken = (token) => {
  accessToken = token;
};
export const whenSessionLost = (callback) => {
  onSessionLost = callback;
};

export class ApiError extends Error {
  constructor(status, error = {}, retryAfter) {
    super(error.message ?? `Request failed (${status})`);
    this.status = status;
    this.code = error.code ?? "UNKNOWN";
    this.details = error.details;
    this.retryAfter = retryAfter ? Number(retryAfter) : undefined; // seconds, from the Retry-After header
  }
}

// Single-flight refresh: if 5 requests get "token expired" at once (or React StrictMode runs the
// startup effect twice), they all wait for ONE refresh call. Two parallel refreshes would break:
// refresh tokens rotate, so the second call would present an already-used token and log the user out.
let refreshing = null;
export function refreshSession() {
  refreshing ??= fetch("/api/v1/auth/refresh", { method: "POST" })
    .then(async (res) => {
      if (!res.ok) {
        accessToken = null;
        return null;
      }
      const data = await res.json();
      accessToken = data.accessToken;
      return data; // { accessToken, user }
    })
    .catch(() => null)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

export async function api(path, { method = "GET", body, headers = {}, retry = true } = {}) {
  const res = await fetch(`/api/v1${path}`, {
    method,
    headers: {
      ...(body !== undefined && { "Content-Type": "application/json" }),
      ...(accessToken && { Authorization: `Bearer ${accessToken}` }),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);

  // Access tokens live 15 minutes. On TOKEN_EXPIRED: refresh once, then repeat the request.
  if (res.status === 401 && data?.error?.code === "TOKEN_EXPIRED" && retry) {
    if (await refreshSession()) return api(path, { method, body, headers, retry: false });
    onSessionLost();
  }
  if (!res.ok) throw new ApiError(res.status, data?.error, res.headers.get("Retry-After"));
  return data;
}

// crypto.randomUUID() only exists on https or localhost. The fallback builds the same kind of
// random (version 4) UUID, so opening the site over a LAN IP still works.
export function newIdempotencyKey() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
