import { Link, useSearchParams } from "react-router";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { api } from "../api/client.js";
import { Button, Card, ErrorBox, SeatsBadge, Spinner } from "../components/ui.jsx";
import { dateTime, rupees } from "../utils/format.js";

const TABS = [
  ["upcoming", "Upcoming"],
  ["past", "Past"],
];

export default function EventsPage() {
  // The tab and page live in the URL (?when=past&page=2): shareable, and Back works.
  const [params, setParams] = useSearchParams();
  const when = params.get("when") ?? "upcoming";
  const page = Number(params.get("page") ?? 1);

  const { data, isPending, error, isFetching } = useQuery({
    queryKey: ["events", when, page], // each tab/page cached separately, like the API's cache keys
    queryFn: () => api(`/events?when=${when}&page=${page}&limit=12`),
    placeholderData: keepPreviousData, // keep the old page visible while the next one loads
  });

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">Events</h1>
          <p className="mt-1 text-slate-500">Hold your seats for 5 minutes, then pay. Seats left update live.</p>
        </div>
        <div className="flex rounded-lg bg-white p-1 ring-1 ring-slate-200">
          {TABS.map(([value, label]) => (
            <button
              key={value}
              onClick={() => setParams({ when: value })}
              className={`rounded-md px-4 py-1.5 text-sm font-medium ${when === value ? "bg-brand-600 text-white" : "text-slate-600"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <ErrorBox error={error} />
      {isPending ? (
        <Spinner />
      ) : data.events.length === 0 ? (
        <p className="py-10 text-slate-500">No {when} events.</p>
      ) : (
        <div className={`grid gap-4 sm:grid-cols-2 lg:grid-cols-3 ${isFetching ? "opacity-70" : ""}`}>
          {data.events.map((e) => (
            <Link key={e._id} to={`/events/${e._id}`} className="group">
              <Card className="h-full transition group-hover:-translate-y-0.5 group-hover:shadow-md">
                <p className="text-xs font-semibold tracking-wide text-brand-600 uppercase">{dateTime(e.eventDate)}</p>
                <h2 className="mt-1 text-lg font-semibold text-slate-900">{e.title}</h2>
                <p className="text-sm text-slate-500">{e.venue}</p>
                <div className="mt-4 flex items-center justify-between">
                  <span className="font-semibold">{rupees(e.price)}</span>
                  {when === "past" ? <span className="text-xs text-slate-400">Ended</span> : <SeatsBadge seatsLeft={e.seatsLeft} totalSeats={e.totalSeats} />}
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}

      {data?.totalPages > 1 && (
        <div className="mt-8 flex items-center justify-center gap-3">
          <Button variant="secondary" disabled={page <= 1} onClick={() => setParams({ when, page: page - 1 })}>Previous</Button>
          <span className="text-sm text-slate-500">Page {page} of {data.totalPages}</span>
          <Button variant="secondary" disabled={page >= data.totalPages} onClick={() => setParams({ when, page: page + 1 })}>Next</Button>
        </div>
      )}
    </div>
  );
}
