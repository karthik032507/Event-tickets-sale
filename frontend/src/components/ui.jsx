import { useEffect, useState } from "react";
import { errorMessage } from "../api/errors.js";

export function Button({ variant = "primary", className = "", ...props }) {
  const styles = {
    primary: "bg-brand-600 text-white hover:bg-brand-700 disabled:bg-brand-600/50",
    secondary: "bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50 disabled:opacity-50",
    danger: "bg-white text-red-600 ring-1 ring-red-200 hover:bg-red-50 disabled:opacity-50",
  };
  return (
    <button
      className={`inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition disabled:cursor-not-allowed ${styles[variant]} ${className}`}
      {...props}
    />
  );
}

export function Card({ className = "", ...props }) {
  return <div className={`rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 ${className}`} {...props} />;
}

export function Field({ label, hint, ...props }) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      <input
        className="mt-1 block w-full rounded-lg border-0 px-3 py-2 ring-1 ring-slate-300 focus:ring-2 focus:ring-brand-500 focus:outline-none"
        {...props}
      />
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export function Spinner({ label = "Loading..." }) {
  return (
    <div className="flex items-center gap-3 py-10 text-slate-500" role="status">
      <span className="size-5 animate-spin rounded-full border-2 border-slate-300 border-t-brand-600" />
      {label}
    </div>
  );
}

// Shows an API error. A 429 counts down its Retry-After seconds live (D89).
export function ErrorBox({ error }) {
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
    <div className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700 ring-1 ring-red-200" role="alert">
      {text}
    </div>
  );
}

export function Badge({ tone = "slate", children }) {
  const tones = {
    slate: "bg-slate-100 text-slate-700",
    green: "bg-emerald-50 text-emerald-700 ring-emerald-200",
    amber: "bg-amber-50 text-amber-700 ring-amber-200",
    red: "bg-red-50 text-red-700 ring-red-200",
  };
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-transparent ${tones[tone]}`}>{children}</span>;
}

// Live seat badge: green plenty, amber few, red none.
export function SeatsBadge({ seatsLeft, totalSeats }) {
  if (seatsLeft <= 0) return <Badge tone="red">Sold out</Badge>;
  if (seatsLeft <= Math.max(5, totalSeats * 0.1)) return <Badge tone="amber">Only {seatsLeft} left</Badge>;
  return <Badge tone="green">{seatsLeft} seats left</Badge>;
}
