import { Link } from "react-router";
import { Poster } from "./Poster.jsx";
import { AvailabilityBadge, Skeleton } from "./ui.jsx";
import { dateParts, rupees, timeOnly } from "../utils/format.js";

export function EventCard({ event, index = 0 }) {
  const d = dateParts(event.eventDate);
  return (
    <Link
      to={`/events/${event._id}`}
      className="group block animate-rise"
      style={{ animationDelay: `${Math.min(index, 8) * 50}ms` }}
    >
      <div className="relative">
        <Poster event={event} className="aspect-[4/5] rounded-2xl ring-1 ring-white/10 transition duration-300 group-hover:-translate-y-1 group-hover:shadow-2xl group-hover:shadow-hot-500/20" />
        <div className="absolute top-3 right-3 rounded-xl bg-white px-2.5 py-1.5 text-center leading-none text-ink-950 shadow-lg">
          <p className="text-[10px] font-bold tracking-wider text-hot-600">{d.month}</p>
          <p className="font-display text-xl font-bold">{d.day}</p>
        </div>
      </div>
      <div className="mt-3 px-0.5">
        <p className="truncate text-sm text-zinc-400">{d.weekday}, {timeOnly(event.eventDate)} · {event.venue}</p>
        <div className="mt-2 flex items-center justify-between gap-2">
          <p className="text-sm text-zinc-300"><span className="font-semibold text-white">{rupees(event.price)}</span> onwards</p>
          <AvailabilityBadge event={event} />
        </div>
      </div>
    </Link>
  );
}

export function EventCardSkeleton() {
  return (
    <div>
      <Skeleton className="aspect-[4/5] rounded-2xl" />
      <Skeleton className="mt-3 h-4 w-3/4" />
      <Skeleton className="mt-2 h-4 w-1/2" />
    </div>
  );
}
