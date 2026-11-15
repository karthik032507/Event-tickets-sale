import { useState } from "react";
import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client.js";
import { Ticket } from "../components/Ticket.jsx";
import { Button, EmptyState, ErrorBox, Skeleton } from "../components/ui.jsx";

// "My tickets": every booking as an e-ticket, upcoming first (soonest), past below.
export default function MyBookingsPage() {
  const [tab, setTab] = useState("upcoming");
  const { data, isPending, error } = useQuery({
    queryKey: ["bookings"],
    queryFn: () => api("/bookings/mine?limit=50"),
    refetchInterval: (q) => (q.state.data?.bookings.some((b) => !b.confirmationSentAt) ? 3000 : false), // until emails are out
  });

  const now = Date.now();
  const all = (data?.bookings ?? []).filter((b) => b.event);
  const upcoming = all.filter((b) => new Date(b.event.eventDate) >= now).sort((a, b) => new Date(a.event.eventDate) - new Date(b.event.eventDate));
  const past = all.filter((b) => new Date(b.event.eventDate) < now);
  const list = tab === "upcoming" ? upcoming : past;

  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-4xl font-bold">My tickets</h1>
          <p className="mt-1 text-zinc-400">Show the QR code at the entrance. No printing needed.</p>
        </div>
        <div className="flex rounded-xl bg-white/[0.05] p-1">
          {[["upcoming", `Upcoming (${upcoming.length})`], ["past", `Past (${past.length})`]].map(([key, label]) => (
            <button key={key} onClick={() => setTab(key)}
              className={`h-9 rounded-lg px-4 text-sm font-semibold transition ${tab === key ? "bg-white text-ink-950" : "text-zinc-300 hover:text-white"}`}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <ErrorBox error={error} className="mt-6" />
      <div className="mt-8 space-y-6">
        {isPending ? (
          <><Skeleton className="h-52 rounded-3xl" /><Skeleton className="h-52 rounded-3xl" /></>
        ) : list.length === 0 ? (
          <EmptyState icon="🎟️" title={tab === "upcoming" ? "No upcoming tickets" : "No past events yet"}>
            {tab === "upcoming" && <Link to="/"><Button className="mt-4">Find something to do</Button></Link>}
          </EmptyState>
        ) : (
          list.map((b, i) => (
            <div key={b._id} className="animate-rise" style={{ animationDelay: `${i * 60}ms` }}>
              <Ticket booking={b} event={b.event} compact />
            </div>
          ))
        )}
      </div>
    </div>
  );
}
