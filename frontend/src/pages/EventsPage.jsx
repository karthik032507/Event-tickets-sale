import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { api } from "../api/client.js";
import { CATEGORIES } from "../lib/categories.js";
import { Poster } from "../components/Poster.jsx";
import { EventCard, EventCardSkeleton } from "../components/EventCard.jsx";
import { AvailabilityBadge, Button, EmptyState, ErrorBox, Skeleton } from "../components/ui.jsx";
import { longDate, rupees, timeOnly } from "../utils/format.js";

const PAGE_SIZE = 12;

// Featured = the hottest open sale (highest share sold), like a "trending now" spot.
function Hero() {
  const { data, isPending } = useQuery({ queryKey: ["events", "featured"], queryFn: () => api("/events?limit=20") });
  const featured = useMemo(() => {
    const open = (data?.events ?? []).filter((e) => new Date(e.saleStartsAt) <= Date.now() && e.seatsLeft > 0);
    return open.sort((a, b) => a.seatsLeft / a.totalSeats - b.seatsLeft / b.totalSeats)[0];
  }, [data]);

  if (isPending) return <Skeleton className="h-[360px] rounded-3xl" />;
  if (!featured) return null;
  return (
    <Link to={`/events/${featured._id}`} className="group relative block overflow-hidden rounded-3xl ring-1 ring-white/10 animate-rise">
      <Poster event={featured} variant="plain" className="absolute inset-0 scale-110 transition duration-700 group-hover:scale-100" />
      <div className="absolute inset-0 bg-gradient-to-r from-ink-950/95 via-ink-950/55 to-transparent" />
      <div className="absolute inset-0 bg-gradient-to-t from-ink-950/60 to-transparent" />
      <div className="relative grid min-h-[360px] items-end gap-6 p-6 sm:p-10 md:grid-cols-[1fr_auto]">
        <div className="max-w-xl">
          <span className="inline-flex items-center gap-2 rounded-full bg-hot-500/15 px-3 py-1 text-xs font-bold tracking-wider text-hot-400 uppercase">
            <span className="size-1.5 animate-pulse rounded-full bg-hot-400" /> Trending now
          </span>
          <h1 className="mt-4 text-4xl leading-[1.05] font-bold sm:text-6xl">{featured.title}</h1>
          <p className="mt-3 text-zinc-300">{longDate(featured.eventDate)} · {timeOnly(featured.eventDate)} · {featured.venue}</p>
          <div className="mt-6 flex flex-wrap items-center gap-4">
            <span className="inline-flex h-12 items-center rounded-xl bg-brand px-6 font-semibold text-white shadow-lg shadow-hot-500/30">Book tickets</span>
            <span className="text-sm text-zinc-300">From <b className="text-white">{rupees(featured.price)}</b></span>
            <AvailabilityBadge event={featured} />
          </div>
        </div>
        <Poster event={featured} className="hidden aspect-[4/5] w-56 rotate-3 rounded-2xl shadow-2xl ring-1 ring-white/20 transition duration-500 group-hover:rotate-0 md:block" />
      </div>
    </Link>
  );
}

export default function EventsPage() {
  const [params, setParams] = useSearchParams();
  const when = params.get("when") ?? "upcoming";
  const category = params.get("category") ?? "";
  const q = params.get("q") ?? "";
  const [search, setSearch] = useState(q);

  // Search as you type, but only send it after 300 ms of no typing (debounce).
  useEffect(() => {
    const t = setTimeout(() => {
      if (search.trim() === q) return;
      const next = new URLSearchParams(params);
      search.trim() ? next.set("q", search.trim()) : next.delete("q");
      setParams(next, { replace: true });
    }, 300);
    return () => clearTimeout(t);
  }, [search]); // eslint-disable-line react-hooks/exhaustive-deps

  const setFilter = (key, value) => {
    const next = new URLSearchParams(params);
    value ? next.set(key, value) : next.delete(key);
    setParams(next);
  };

  const query = useInfiniteQuery({
    queryKey: ["events", when, category, q],
    queryFn: ({ pageParam }) =>
      api(`/events?${new URLSearchParams({ when, page: pageParam, limit: PAGE_SIZE, ...(category && { category }), ...(q && { q }) })}`),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
  });
  const events = query.data?.pages.flatMap((p) => p.events) ?? [];
  const total = query.data?.pages[0]?.total ?? 0;
  const filtering = Boolean(category || q || when !== "upcoming");

  return (
    <div className="mx-auto max-w-6xl px-4 pt-6">
      {!filtering && <Hero />}

      <section className="mt-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-3xl font-bold">{when === "past" ? "Past events" : "Discover events"}</h2>
            <p className="mt-1 text-sm text-zinc-400">{query.isPending ? " " : `${total} ${total === 1 ? "event" : "events"}`}</p>
          </div>
          <div className="relative w-full sm:w-80">
            <svg viewBox="0 0 24 24" className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 fill-none stroke-zinc-500 stroke-2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search events or venues"
              aria-label="Search events"
              className="h-11 w-full rounded-xl border border-white/10 bg-ink-850 pr-3 pl-10 text-sm text-white placeholder:text-zinc-500 focus:border-hot-500 focus:ring-2 focus:ring-hot-500/25 focus:outline-none"
            />
          </div>
        </div>

        <div className="-mx-4 mt-5 flex gap-2 overflow-x-auto px-4 pb-2 [scrollbar-width:none]">
          <Chip active={!category} onClick={() => setFilter("category", "")}>All</Chip>
          {Object.entries(CATEGORIES).filter(([k]) => k !== "other").map(([key, c]) => (
            <Chip key={key} active={category === key} onClick={() => setFilter("category", category === key ? "" : key)}>
              <span>{c.icon}</span> {c.label}
            </Chip>
          ))}
          <span className="mx-1 w-px shrink-0 bg-white/10" />
          <Chip active={when === "past"} onClick={() => setFilter("when", when === "past" ? "" : "past")}>🕘 Past events</Chip>
        </div>

        <ErrorBox error={query.error} className="mt-6" />
        <div className="mt-6 grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 lg:grid-cols-4">
          {query.isPending
            ? Array.from({ length: 8 }, (_, i) => <EventCardSkeleton key={i} />)
            : events.map((e, i) => <EventCard key={e._id} event={e} index={i} />)}
        </div>
        {!query.isPending && events.length === 0 && (
          <EmptyState icon="🔍" title="No events found">
            {q ? <>Nothing matches “{q}”. </> : null}
            <button className="font-semibold text-hot-400" onClick={() => { setSearch(""); setParams({}); }}>Clear filters</button>
          </EmptyState>
        )}
        {query.hasNextPage && (
          <div className="mt-10 text-center">
            <Button variant="secondary" onClick={() => query.fetchNextPage()} disabled={query.isFetchingNextPage}>
              {query.isFetchingNextPage ? "Loading..." : "Show more events"}
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}

function Chip({ active, children, ...props }) {
  return (
    <button
      className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-medium transition ${
        active ? "bg-white text-ink-950" : "bg-white/[0.06] text-zinc-300 ring-1 ring-white/10 hover:bg-white/[0.1]"
      }`}
      {...props}
    >
      {children}
    </button>
  );
}
