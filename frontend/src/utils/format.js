export const rupees = (n) => `₹${Number(n).toLocaleString("en-IN")}`;

export const dateTime = (d) =>
  new Date(d).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export const longDate = (d) => new Date(d).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

export const timeOnly = (d) => new Date(d).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

export const shortDate = (d) => new Date(d).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" });

// Calendar tile on cards: { day: "18", month: "NOV", weekday: "WED" }
export const dateParts = (d) => {
  const date = new Date(d);
  return {
    day: date.toLocaleDateString("en-IN", { day: "numeric" }),
    month: date.toLocaleDateString("en-IN", { month: "short" }).toUpperCase(),
    weekday: date.toLocaleDateString("en-IN", { weekday: "short" }).toUpperCase(),
  };
};

// <input type="datetime-local"> wants "2026-12-31T18:30" in LOCAL time; the API speaks ISO (UTC).
export function toLocalInput(d) {
  if (!d) return "";
  const date = new Date(d);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

export const mmss = (seconds) => {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

// "2d 4h", "3h 12m", "45m 10s" until a moment.
export function until(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  return `${m}m ${s % 60}s`;
}

export const shortId = (id) => String(id).slice(-8).toUpperCase();

// "Add to calendar": a standard .ics file every calendar app understands.
export function downloadIcs({ title, venue, start, description, uid }) {
  const stamp = (d) => new Date(d).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const end = new Date(new Date(start).getTime() + 3 * 3600_000);
  const ics = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//FlashSale//Tickets//EN", "BEGIN:VEVENT",
    `UID:${uid}@flashsale`, `DTSTAMP:${stamp(Date.now())}`, `DTSTART:${stamp(start)}`, `DTEND:${stamp(end)}`,
    `SUMMARY:${title}`, `LOCATION:${venue}`, `DESCRIPTION:${description}`, "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n");
  const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: `${title.replace(/\W+/g, "-")}.ics` });
  a.click();
  URL.revokeObjectURL(url);
}
