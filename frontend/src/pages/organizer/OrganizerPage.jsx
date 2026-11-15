import { Link } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../api/client.js";
import { Poster } from "../../components/Poster.jsx";
import { AvailabilityBadge, Button, Card, EmptyState, ErrorBox, Skeleton } from "../../components/ui.jsx";
import { dateTime, rupees } from "../../utils/format.js";

export default function OrganizerPage() {
  const queryClient = useQueryClient();
  const { data, isPending, error } = useQuery({
    queryKey: ["my-events"],
    queryFn: () => api("/events/mine?limit=50"),
    refetchInterval: 10_000, // live-ish dashboard
  });
  const remove = useMutation({
    mutationFn: (id) => api(`/events/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["my-events"] });
      queryClient.invalidateQueries({ queryKey: ["events"] });
    },
  });

  const events = data?.events ?? [];
  const now = Date.now();
  const sold = events.reduce((s, e) => s + e.soldSeats, 0);
  const revenue = events.reduce((s, e) => s + e.soldSeats * e.price, 0);
  const live = events.filter((e) => new Date(e.saleStartsAt) <= now && new Date(e.eventDate) > now).length;
  const onHold = events.reduce((s, e) => s + Math.max(0, e.totalSeats - e.soldSeats - e.seatsLeft), 0);

  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-4xl font-bold">Organizer dashboard</h1>
          <p className="mt-1 text-zinc-400">Sales update live. "Reserved" are tickets people are paying for right now.</p>
        </div>
        <Link to="/organizer/new"><Button>+ Create event</Button></Link>
      </div>

      <div className="mt-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Revenue" value={rupees(revenue)} loading={isPending} accent />
        <Stat label="Tickets sold" value={sold.toLocaleString("en-IN")} loading={isPending} />
        <Stat label="Reserved right now" value={onHold} loading={isPending} />
        <Stat label="Sales live" value={`${live} / ${events.length}`} loading={isPending} />
      </div>

      <ErrorBox error={error ?? remove.error} className="mt-6" />
      <div className="mt-8 space-y-3">
        {isPending ? (
          Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-24" />)
        ) : events.length === 0 ? (
          <EmptyState icon="🎪" title="No events yet">Create your first event and start selling.</EmptyState>
        ) : (
          events.map((e) => {
            const pct = Math.round((e.soldSeats / e.totalSeats) * 100);
            return (
              <Card key={e._id} className="flex flex-wrap items-center gap-4 p-4">
                <Poster event={e} variant="plain" className="h-16 w-13 shrink-0 rounded-lg" />
                <div className="min-w-[180px] flex-1">
                  <Link to={`/events/${e._id}`} className="font-semibold text-white hover:text-hot-400">{e.title}</Link>
                  <p className="text-sm text-zinc-400">{dateTime(e.eventDate)} · {rupees(e.price)}</p>
                </div>
                <div className="w-44">
                  <div className="flex justify-between text-xs text-zinc-400"><span>{e.soldSeats} / {e.totalSeats} sold</span><span>{pct}%</span></div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-brand" style={{ width: `${pct}%` }} /></div>
                </div>
                <div className="w-28 text-right"><AvailabilityBadge event={e} /></div>
                <div className="flex gap-1">
                  <Link to={`/organizer/events/${e._id}/bookings`}><Button variant="ghost" size="sm">Attendees</Button></Link>
                  <Link to={`/organizer/events/${e._id}/edit`}><Button variant="ghost" size="sm">Edit</Button></Link>
                  <Button variant="ghost" size="sm" className="text-red-300" disabled={remove.isPending}
                    onClick={() => confirm(`Delete "${e.title}"? This can't be undone.`) && remove.mutate(e._id)}>
                    Delete
                  </Button>
                </div>
              </Card>
            );
          })
        )}
      </div>
    </div>
  );
}

function Stat({ label, value, loading, accent }) {
  return (
    <Card className={`p-5 ${accent ? "bg-gradient-to-br from-hot-500/20 to-flame-500/5" : ""}`}>
      <p className="text-xs font-semibold tracking-wide text-zinc-400 uppercase">{label}</p>
      {loading ? <Skeleton className="mt-2 h-8 w-24" /> : <p className="mt-1 font-display text-3xl font-bold text-white">{value}</p>}
    </Card>
  );
}
