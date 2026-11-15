import { useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "../api/client.js";
import { useAuth } from "../auth/AuthContext.jsx";
import { categoryOf } from "../lib/categories.js";
import { Poster } from "../components/Poster.jsx";
import { AvailabilityBadge, Button, ErrorBox, QuantityStepper, Skeleton, availability, useNow } from "../components/ui.jsx";
import { longDate, rupees, timeOnly, until } from "../utils/format.js";

const MAX_TICKETS = 4; // D57, same limit as the API

export default function EventPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [quantity, setQuantity] = useState(1);
  const now = useNow();

  // D85: refetch every 5 s so availability moves while you look (the event is cached server-side;
  // only the seat count is live, one Redis read, so this is cheap).
  const { data, isPending, error } = useQuery({
    queryKey: ["event", id],
    queryFn: () => api(`/events/${id}`),
    refetchInterval: 5_000,
  });

  // "Book now" reserves the tickets (a hold) and goes straight to payment, where the 5-minute timer runs.
  const book = useMutation({
    mutationFn: () => api("/holds", { method: "POST", body: { eventId: id, quantity } }),
    onSuccess: ({ hold }) => navigate(`/checkout/${hold.id}`),
  });

  if (isPending) return <EventSkeleton />;
  if (error) return <div className="mx-auto max-w-6xl px-4 py-10"><ErrorBox error={error} /></div>;

  const e = data.event;
  const cat = categoryOf(e.category);
  const status = availability(e);
  const max = Math.max(1, Math.min(MAX_TICKETS, e.seatsLeft));
  const qty = Math.min(quantity, max);
  const pendingHold = book.error?.code === "HOLD_EXISTS" ? book.error.details?.holdId : null;
  const soldPct = Math.round(((e.totalSeats - Math.max(0, e.seatsLeft)) / e.totalSeats) * 100);

  function onBook() {
    if (!user) return navigate("/login", { state: { from: location.pathname } });
    book.mutate();
  }

  const cta =
    status.state === "ended" ? { label: "Event ended", disabled: true }
    : status.state === "soon" ? { label: `Sale opens in ${until(new Date(e.saleStartsAt) - now)}`, disabled: true }
    : status.state === "soldout" ? { label: "Sold out", disabled: true }
    : { label: book.isPending ? "Reserving your tickets..." : `Book now · ${rupees(qty * e.price)}`, disabled: book.isPending };

  return (
    <div className="pb-28 lg:pb-0">
      {/* Banner: the poster, blurred, behind the title */}
      <section className="relative overflow-hidden border-b border-white/[0.06]">
        <Poster event={e} variant="plain" className="absolute inset-0 scale-125 opacity-90 blur-2xl" />
        <div className="absolute inset-0 bg-gradient-to-b from-ink-950/10 via-ink-950/55 to-ink-950" />
        <div className="relative mx-auto grid max-w-6xl gap-8 px-4 pt-8 pb-10 md:grid-cols-[260px_1fr] md:items-end">
          <Poster event={e} className="mx-auto aspect-[4/5] w-56 rounded-2xl shadow-2xl ring-1 ring-white/20 md:w-full" />
          <div>
            <Link to="/" className="text-sm text-zinc-400 hover:text-white">← All events</Link>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-white">{cat.icon} {cat.label}</span>
              <AvailabilityBadge event={e} />
            </div>
            <h1 className="mt-3 text-4xl leading-tight font-bold sm:text-5xl">{e.title}</h1>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <Info icon="📅" title={longDate(e.eventDate)} sub={`${timeOnly(e.eventDate)} onwards`} />
              <Info icon="📍" title={e.venue} sub={<a className="text-hot-400 hover:underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(e.venue)}`}>Get directions</a>} />
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-10 lg:grid-cols-[1fr_380px]">
        <div className="space-y-10">
          <section>
            <h2 className="text-xl font-semibold">About the event</h2>
            <p className="mt-3 leading-relaxed whitespace-pre-line text-zinc-300">{e.description || "Details coming soon."}</p>
            <p className="mt-3 text-sm text-zinc-500">Presented by {e.createdBy?.name}</p>
          </section>
          <section>
            <h2 className="text-xl font-semibold">Good to know</h2>
            <ul className="mt-4 grid gap-3 sm:grid-cols-2">
              <Know icon="🎟️" title={`Up to ${MAX_TICKETS} tickets per booking`} text="Keeps it fair when demand is high." />
              <Know icon="⏱️" title="Your tickets are held while you pay" text="5 minutes to complete payment, then they're released." />
              <Know icon="📧" title="Instant e-ticket" text="Shown in My tickets and sent by email." />
              <Know icon="🔒" title="Never charged twice" text="Retries and double taps can't create a second booking." />
            </ul>
          </section>
        </div>

        {/* Booking card (desktop) */}
        <aside className="hidden lg:block">
          <div className="sticky top-24 rounded-2xl border border-white/10 bg-ink-900/90 p-6 shadow-2xl backdrop-blur">
            <BookingPanel e={e} status={status} qty={qty} max={max} setQuantity={setQuantity} soldPct={soldPct} cta={cta} onBook={onBook} error={book.error} pendingHold={pendingHold} />
          </div>
        </aside>
      </div>

      {/* Sticky booking bar (mobile) */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-white/10 bg-ink-900/95 p-4 backdrop-blur-xl lg:hidden">
        {pendingHold ? (
          <Link to={`/checkout/${pendingHold}`}><Button className="w-full" size="lg">Continue to payment →</Button></Link>
        ) : (
          <div className="flex items-center gap-4">
            {!cta.disabled && <QuantityStepper value={qty} max={max} onChange={setQuantity} />}
            <Button className="flex-1" size="lg" disabled={cta.disabled} onClick={onBook}>{cta.label}</Button>
          </div>
        )}
        <ErrorBox error={pendingHold ? null : book.error} className="mt-3" />
      </div>
    </div>
  );
}

function BookingPanel({ e, status, qty, max, setQuantity, soldPct, cta, onBook, error, pendingHold }) {
  return (
    <>
      <p className="text-sm text-zinc-400">Price per ticket</p>
      <p className="font-display text-3xl font-bold text-white">{rupees(e.price)}</p>

      {status.state !== "ended" && status.state !== "soon" && (
        <div className="mt-5">
          <div className="flex justify-between text-xs text-zinc-400">
            <span>{soldPct}% sold</span>
            <span>{status.state === "soldout" ? "No tickets left" : status.label}</span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full bg-brand transition-all duration-700" style={{ width: `${soldPct}%` }} />
          </div>
        </div>
      )}

      {pendingHold ? (
        <div className="mt-6 rounded-xl border border-hot-500/30 bg-hot-500/10 p-4">
          <p className="font-semibold text-white">You already have tickets reserved</p>
          <p className="mt-1 text-sm text-zinc-300">Finish paying for them before the timer runs out.</p>
          <Link to={`/checkout/${pendingHold}`}><Button className="mt-4 w-full">Continue to payment →</Button></Link>
        </div>
      ) : (
        <>
          {!cta.disabled && (
            <div className="mt-6 flex items-center justify-between">
              <div>
                <p className="font-medium text-white">Tickets</p>
                <p className="text-xs text-zinc-500">Max {max} per booking</p>
              </div>
              <QuantityStepper value={qty} max={max} onChange={setQuantity} />
            </div>
          )}
          <Button className="mt-6 w-full" size="lg" disabled={cta.disabled} onClick={onBook}>{cta.label}</Button>
          {status.state === "soldout" && <p className="mt-3 text-center text-xs text-zinc-500">Unpaid reservations are released after 5 minutes. Check back soon.</p>}
          {status.state === "soon" && <p className="mt-3 text-center text-xs text-zinc-500">Bookings open {longDate(e.saleStartsAt)}, {timeOnly(e.saleStartsAt)}.</p>}
          {!cta.disabled && <p className="mt-3 text-center text-xs text-zinc-500">No charge until you pay on the next step.</p>}
          <ErrorBox error={error} className="mt-4" />
        </>
      )}
    </>
  );
}

function Info({ icon, title, sub }) {
  return (
    <div className="flex gap-3 rounded-xl bg-white/[0.05] p-3.5 ring-1 ring-white/10 backdrop-blur">
      <span className="text-xl">{icon}</span>
      <div className="min-w-0">
        <p className="truncate font-medium text-white">{title}</p>
        <p className="text-sm text-zinc-400">{sub}</p>
      </div>
    </div>
  );
}

function Know({ icon, title, text }) {
  return (
    <li className="flex gap-3 rounded-xl border border-white/[0.07] bg-ink-900/60 p-4">
      <span className="text-xl">{icon}</span>
      <div>
        <p className="font-medium text-white">{title}</p>
        <p className="mt-0.5 text-sm text-zinc-400">{text}</p>
      </div>
    </li>
  );
}

function EventSkeleton() {
  return (
    <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 md:grid-cols-[260px_1fr]">
      <Skeleton className="aspect-[4/5] rounded-2xl" />
      <div className="space-y-4">
        <Skeleton className="h-6 w-32" />
        <Skeleton className="h-12 w-3/4" />
        <Skeleton className="h-20 w-full" />
      </div>
    </div>
  );
}
