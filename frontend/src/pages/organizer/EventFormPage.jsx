import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../api/client.js";
import { CATEGORIES } from "../../lib/categories.js";
import { Poster } from "../../components/Poster.jsx";
import { Button, Card, ErrorBox, Field, Skeleton } from "../../components/ui.jsx";
import { longDate, rupees, toLocalInput } from "../../utils/format.js";

// Create (organizer/new) and edit (organizer/events/:id/edit) share this form.
export default function EventFormPage() {
  const { id } = useParams();
  const editing = Boolean(id);
  const { data, isPending, error } = useQuery({ queryKey: ["event", id], queryFn: () => api(`/events/${id}`), enabled: editing });
  if (editing && isPending) return <div className="mx-auto max-w-5xl px-4 py-10"><Skeleton className="h-96" /></div>;
  if (error) return <div className="mx-auto max-w-5xl px-4 py-10"><ErrorBox error={error} /></div>;
  return <EventForm event={data?.event} />;
}

function EventForm({ event }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [form, setForm] = useState(() => ({
    title: event?.title ?? "",
    category: event?.category ?? "music",
    description: event?.description ?? "",
    venue: event?.venue ?? "",
    eventDate: toLocalInput(event?.eventDate),
    saleStartsAt: toLocalInput(event?.saleStartsAt),
    totalSeats: event?.totalSeats ?? 200,
    price: event?.price ?? 999,
  }));
  const set = (name) => (e) => setForm({ ...form, [name]: e.target.value });

  const save = useMutation({
    mutationFn: () => {
      const body = {
        title: form.title,
        category: form.category,
        description: form.description,
        venue: form.venue,
        eventDate: new Date(form.eventDate).toISOString(), // local input -> UTC ISO for the API
        totalSeats: Number(form.totalSeats),
        price: Number(form.price),
        ...(form.saleStartsAt && { saleStartsAt: new Date(form.saleStartsAt).toISOString() }),
      };
      if (!event) return api("/events", { method: "POST", body });
      // PATCH only what changed: resending totalSeats during a live sale would be refused.
      const before = { ...event, eventDate: new Date(event.eventDate).toISOString(), saleStartsAt: new Date(event.saleStartsAt).toISOString() };
      const changes = Object.fromEntries(Object.entries(body).filter(([k, v]) => String(v) !== String(before[k] ?? "")));
      return Object.keys(changes).length ? api(`/events/${event._id}`, { method: "PATCH", body: changes }) : { event };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["my-events"] });
      queryClient.invalidateQueries({ queryKey: ["events"] });
      if (event) queryClient.invalidateQueries({ queryKey: ["event", event._id] });
      navigate("/organizer");
    },
  });

  const preview = { _id: event?._id ?? "preview", title: form.title || "Your event title", category: form.category };

  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <Link to="/organizer" className="text-sm text-zinc-400 hover:text-white">← Dashboard</Link>
      <h1 className="mt-2 text-4xl font-bold">{event ? "Edit event" : "Create an event"}</h1>

      <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_280px]">
        <Card className="p-6 sm:p-8">
          <form className="grid gap-5 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
            <Field className="sm:col-span-2" label="Title" required maxLength={150} value={form.title} onChange={set("title")} placeholder="e.g. Sunset Sessions Vol. 3" />
            <div className="sm:col-span-2">
              <span className="text-xs font-semibold tracking-wide text-zinc-400 uppercase">Category</span>
              <div className="mt-2 flex flex-wrap gap-2">
                {Object.entries(CATEGORIES).map(([key, c]) => (
                  <button type="button" key={key} onClick={() => setForm({ ...form, category: key })}
                    className={`h-9 rounded-full px-4 text-sm font-medium transition ${form.category === key ? "bg-white text-ink-950" : "bg-white/[0.06] text-zinc-300 ring-1 ring-white/10"}`}>
                    {c.icon} {c.label}
                  </button>
                ))}
              </div>
            </div>
            <label className="block sm:col-span-2">
              <span className="text-xs font-semibold tracking-wide text-zinc-400 uppercase">Description</span>
              <textarea rows={4} maxLength={2000} value={form.description} onChange={set("description")} placeholder="What should people expect?"
                className="mt-1.5 block w-full rounded-xl border border-white/10 bg-ink-850 px-3.5 py-2.5 text-[15px] text-white placeholder:text-zinc-600 focus:border-hot-500 focus:ring-2 focus:ring-hot-500/25 focus:outline-none" />
            </label>
            <Field className="sm:col-span-2" label="Venue" required maxLength={200} value={form.venue} onChange={set("venue")} placeholder="Venue, City" />
            <Field label="Event starts" type="datetime-local" required value={form.eventDate} onChange={set("eventDate")} />
            <Field label="Bookings open" type="datetime-local" value={form.saleStartsAt} onChange={set("saleStartsAt")} hint="Empty = open immediately" />
            <Field label="Total tickets" type="number" min={1} max={100000} required value={form.totalSeats} onChange={set("totalSeats")}
              hint={event ? "Once sales open, tickets can only be added" : undefined} />
            <Field label="Price (₹)" type="number" min={0} step={1} required value={form.price} onChange={set("price")} hint="Whole rupees" />
            <div className="space-y-3 sm:col-span-2">
              <ErrorBox error={save.error} />
              <Button size="lg" disabled={save.isPending}>{save.isPending ? "Saving..." : event ? "Save changes" : "Publish event"}</Button>
            </div>
          </form>
        </Card>

        <aside className="space-y-3">
          <p className="text-xs font-semibold tracking-wide text-zinc-400 uppercase">Live preview</p>
          <Poster event={preview} className="aspect-[4/5] rounded-2xl ring-1 ring-white/10" />
          <p className="text-sm text-zinc-400">{form.eventDate ? longDate(form.eventDate) : "Pick a date"} · {form.venue || "Venue"}</p>
          <p className="text-sm text-white"><b>{rupees(form.price || 0)}</b> · {form.totalSeats || 0} tickets</p>
          <p className="text-xs text-zinc-500">Poster art is generated from the category.</p>
        </aside>
      </div>
    </div>
  );
}
