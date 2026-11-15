import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Poster } from "./Poster.jsx";
import { Badge } from "./ui.jsx";
import { rupees, shortDate, shortId, timeOnly } from "../utils/format.js";

// The QR encodes the booking id: what a door scanner would look up.
function useQr(text) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    QRCode.toDataURL(text, { margin: 1, width: 240, color: { dark: "#08080d", light: "#ffffff" } }).then(setSrc);
  }, [text]);
  return src;
}

// An e-ticket: event on the left, a perforated tear line, and the QR stub on the right.
export function Ticket({ booking, event, compact = false }) {
  const qr = useQr(`FLASHSALE-TICKET:${booking._id}`);
  const past = new Date(event.eventDate) < Date.now();

  return (
    <div className={`flex flex-col overflow-hidden rounded-3xl bg-white text-ink-950 shadow-2xl sm:flex-row ${past ? "opacity-75 grayscale-[40%]" : ""}`}>
      <div className="flex flex-1 flex-col sm:flex-row">
        <Poster event={event} variant="plain" className={`${compact ? "h-24 sm:h-auto sm:w-28" : "h-36 sm:h-auto sm:w-44"} shrink-0`} />
        <div className="flex-1 p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <p className="text-xs font-bold tracking-widest text-hot-600 uppercase">{past ? "Past event" : "Admit " + booking.quantity}</p>
            {booking.confirmationSentAt !== undefined &&
              (booking.confirmationSentAt ? <Badge tone="green" className="!bg-emerald-50 !text-emerald-700">Emailed</Badge> : <Badge className="!bg-amber-50 !text-amber-700">Email on its way</Badge>)}
          </div>
          <h3 className={`mt-1 font-display font-bold text-ink-950 ${compact ? "text-xl" : "text-2xl"}`}>{event.title}</h3>
          <dl className={`mt-4 grid grid-cols-2 gap-x-6 gap-y-3 text-sm ${compact ? "" : "sm:grid-cols-3"}`}>
            <Item label="Date" value={shortDate(event.eventDate)} />
            <Item label="Time" value={timeOnly(event.eventDate)} />
            <Item label="Venue" value={event.venue} />
            <Item label="Tickets" value={`${booking.quantity} × Admission`} />
            <Item label="Paid" value={rupees(booking.totalAmount)} />
            <Item label="Booking ID" value={shortId(booking._id)} mono />
          </dl>
        </div>
      </div>
      {/* tear line */}
      <div className="relative h-px border-t-2 border-dashed border-zinc-300 sm:h-auto sm:w-px sm:border-t-0 sm:border-l-2">
        <span className="absolute -top-3 -left-3 size-6 rounded-full bg-ink-950 sm:-top-3 sm:-left-3" />
        <span className="absolute -top-3 -right-3 size-6 rounded-full bg-ink-950 sm:top-auto sm:-bottom-3 sm:left-[-12px]" />
      </div>
      <div className="flex items-center justify-center gap-4 p-5 sm:w-48 sm:flex-col sm:gap-2">
        {qr ? <img src={qr} alt={`QR code for booking ${shortId(booking._id)}`} className={compact ? "size-24" : "size-32"} /> : <div className="size-32 rounded bg-zinc-100" />}
        <p className="text-center text-[11px] text-zinc-500">Show this at the entrance</p>
      </div>
    </div>
  );
}

function Item({ label, value, mono }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-semibold tracking-wide text-zinc-500 uppercase">{label}</dt>
      <dd className={`mt-0.5 truncate font-semibold text-ink-950 ${mono ? "font-mono" : ""}`}>{value}</dd>
    </div>
  );
}
