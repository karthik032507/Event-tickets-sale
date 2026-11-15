import { useEffect, useState } from "react";
import { errorMessage } from "../api/errors.js";

export function Button({ variant = "primary", size = "md", className = "", ...props }) {
  const variants = {
    primary: "bg-brand text-white shadow-lg shadow-hot-500/25 hover:brightness-110 active:brightness-95",
    secondary: "bg-white/[0.07] text-white ring-1 ring-white/10 hover:bg-white/[0.12]",
    ghost: "text-zinc-300 hover:bg-white/[0.06] hover:text-white",
    danger: "text-red-300 ring-1 ring-red-400/30 hover:bg-red-500/10",
    light: "bg-white text-ink-950 hover:bg-zinc-200",
  };
  const sizes = { sm: "h-9 px-3.5 text-sm", md: "h-11 px-5 text-sm", lg: "h-13 px-6 text-base" };
  return (
    <button
      className={`inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none ${variants[variant]} ${sizes[size]} ${className}`}
      {...props}
    />
  );
}

export function Card({ className = "", ...props }) {
  return <div className={`rounded-2xl border border-white/[0.07] bg-ink-900/80 backdrop-blur ${className}`} {...props} />;
}

export function Field({ label, hint, error, className = "", ...props }) {
  return (
    <label className={`block ${className}`}>
      <span className="text-xs font-semibold tracking-wide text-zinc-400 uppercase">{label}</span>
      <input
        className={`mt-1.5 block h-11 w-full rounded-xl border bg-ink-850 px-3.5 text-[15px] text-white placeholder:text-zinc-600 focus:border-hot-500 focus:ring-2 focus:ring-hot-500/25 focus:outline-none ${error ? "border-red-400/60" : "border-white/10"}`}
        {...props}
      />
      {(error || hint) && <span className={`mt-1.5 block text-xs ${error ? "text-red-300" : "text-zinc-500"}`}>{error ?? hint}</span>}
    </label>
  );
}

export function Skeleton({ className = "" }) {
  return <div className={`skeleton rounded-xl ${className}`} />;
}

// Shows an API error in plain words. A 429 counts down its Retry-After seconds live (D89).
export function ErrorBox({ error, className = "" }) {
  const [left, setLeft] = useState(error?.retryAfter);
  useEffect(() => {
    setLeft(error?.retryAfter);
    if (!error?.retryAfter) return;
    const t = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [error]);
  if (!error) return null;
  const text = error.code === "RATE_LIMITED" ? errorMessage({ ...error, retryAfter: left }) : errorMessage(error);
  return (
    <div className={`flex gap-3 rounded-xl border border-red-400/25 bg-red-500/10 px-4 py-3 text-sm text-red-200 ${className}`} role="alert">
      <span aria-hidden="true">⚠</span>
      <span>{text}</span>
    </div>
  );
}

export function Badge({ tone = "neutral", className = "", children }) {
  const tones = {
    neutral: "bg-white/[0.07] text-zinc-300",
    green: "bg-emerald-400/12 text-emerald-300",
    amber: "bg-amber-400/12 text-amber-300",
    red: "bg-red-400/12 text-red-300",
    hot: "bg-hot-500/15 text-hot-400",
    lime: "bg-lime-glow/12 text-lime-glow",
  };
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${tones[tone]} ${className}`}>{children}</span>;
}

// Availability, the way ticket sites word it: never "498 seats left" on a big show.
export function availability(event) {
  const now = Date.now();
  if (new Date(event.eventDate) <= now) return { tone: "neutral", label: "Event ended", state: "ended" };
  if (new Date(event.saleStartsAt) > now) return { tone: "lime", label: "Coming soon", state: "soon" };
  if (event.seatsLeft <= 0) return { tone: "red", label: "Sold out", state: "soldout" };
  const ratio = event.seatsLeft / event.totalSeats;
  if (event.seatsLeft <= 20 || ratio <= 0.1) return { tone: "red", label: `Only ${event.seatsLeft} left`, state: "few" };
  if (ratio <= 0.3) return { tone: "amber", label: "Selling fast", state: "fast" };
  return { tone: "green", label: "Available", state: "open" };
}

export function AvailabilityBadge({ event }) {
  const a = availability(event);
  return (
    <Badge tone={a.tone}>
      {a.state === "fast" || a.state === "few" ? <span className="size-1.5 rounded-full bg-current" /> : null}
      {a.label}
    </Badge>
  );
}

export function QuantityStepper({ value, min = 1, max, onChange }) {
  const btn = "grid size-10 place-items-center rounded-xl bg-white/[0.07] text-xl text-white transition hover:bg-white/[0.14] disabled:opacity-30";
  return (
    <div className="flex items-center gap-3">
      <button type="button" className={btn} disabled={value <= min} onClick={() => onChange(value - 1)} aria-label="Fewer tickets">−</button>
      <span className="w-8 text-center font-display text-2xl font-bold text-white tabular-nums" aria-live="polite">{value}</span>
      <button type="button" className={btn} disabled={value >= max} onClick={() => onChange(value + 1)} aria-label="More tickets">+</button>
    </div>
  );
}

export function EmptyState({ icon, title, children }) {
  return (
    <div className="rounded-2xl border border-dashed border-white/10 px-6 py-14 text-center">
      <p className="text-4xl">{icon}</p>
      <h3 className="mt-3 text-lg font-semibold">{title}</h3>
      <div className="mt-1 text-sm text-zinc-400">{children}</div>
    </div>
  );
}

// Ticks once a second (countdowns).
export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}
