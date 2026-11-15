import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "../api/client.js";
import { useAuth } from "../auth/AuthContext.jsx";
import { Button, Card, ErrorBox, SeatsBadge, Spinner } from "../components/ui.jsx";
import { dateTime, rupees } from "../utils/format.js";

const MAX_SEATS = 4; // D57, same limit as the API

export default function EventPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [quantity, setQuantity] = useState(1);

  // D85: poll every 5 s so "seats left" moves while you look. The event itself is cached on the
  // server; only the seat number is live (one Redis read), so polling is cheap.
  const { data, isPending, error } = useQuery({
    queryKey: ["event", id],
    queryFn: () => api(`/events/${id}`),
    refetchInterval: 5_000,
  });

  const hold = useMutation({
    mutationFn: () => api("/holds", { method: "POST", body: { eventId: id, quantity } }),
    onSuccess: ({ hold }) => navigate(`/checkout/${hold.id}`),
  });

  if (isPending) return <Spinner />;
  if (error) return <ErrorBox error={error} />;
  const e = data.event;
  const now = Date.now();
  const saleOpen = new Date(e.saleStartsAt) <= now;
  const ended = new Date(e.eventDate) <= now;
  const maxQty = Math.min(MAX_SEATS, e.seatsLeft);
  const existingHold = hold.error?.code === "HOLD_EXISTS" ? hold.error.details?.holdId : null;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <div>
        <Link to="/" className="text-sm text-slate-500 hover:text-slate-800">← All events</Link>
        <p className="mt-4 text-sm font-semibold tracking-wide text-brand-600 uppercase">{dateTime(e.eventDate)}</p>
        <h1 className="mt-1 text-3xl font-bold text-slate-900">{e.title}</h1>
        <p className="mt-1 text-slate-500">{e.venue} · organised by {e.createdBy?.name}</p>
        {e.description && <p className="mt-6 leading-relaxed whitespace-pre-line">{e.description}</p>}
      </div>

      <Card className="h-fit lg:sticky lg:top-24">
        <div className="flex items-center justify-between">
          <span className="text-2xl font-bold">{rupees(e.price)}</span>
          {!ended && <SeatsBadge seatsLeft={e.seatsLeft} totalSeats={e.totalSeats} />}
        </div>
        <p className="mt-1 text-xs text-slate-400">Live: updates every 5 seconds · {e.totalSeats} seats in total</p>

        <div className="mt-5 space-y-3">
          {ended ? (
            <p className="text-sm text-slate-500">This event has already taken place.</p>
          ) : !saleOpen ? (
            <p className="text-sm text-slate-500">Sale opens {dateTime(e.saleStartsAt)}.</p>
          ) : e.seatsLeft <= 0 ? (
            <p className="text-sm text-slate-500">Sold out right now. Unpaid holds expire after 5 minutes, so seats may come back.</p>
          ) : !user ? (
            <Link to="/login" state={{ from: `/events/${id}` }}>
              <Button className="w-full">Log in to book</Button>
            </Link>
          ) : (
            <>
              <label className="block text-sm font-medium text-slate-700">
                Seats
                <select
                  value={Math.min(quantity, maxQty)}
                  onChange={(ev) => setQuantity(Number(ev.target.value))}
                  className="mt-1 block w-full rounded-lg px-3 py-2 ring-1 ring-slate-300"
                >
                  {Array.from({ length: maxQty }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>{n} × {rupees(e.price)} = {rupees(n * e.price)}</option>
                  ))}
                </select>
              </label>
              <Button className="w-full" disabled={hold.isPending} onClick={() => hold.mutate()}>
                {hold.isPending ? "Holding..." : `Hold ${Math.min(quantity, maxQty)} seat(s) for 5 minutes`}
              </Button>
              <p className="text-xs text-slate-400">Max {MAX_SEATS} seats per hold. Nothing is charged until you pay.</p>
            </>
          )}
          <ErrorBox error={hold.error} />
          {existingHold && (
            <Link to={`/checkout/${existingHold}`} className="block text-sm font-semibold text-brand-600">Go to your hold →</Link>
          )}
        </div>
      </Card>
    </div>
  );
}
