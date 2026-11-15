import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../api/client.js";
import { Button, Card, ErrorBox, Field, Spinner } from "../../components/ui.jsx";
import { toLocalInput } from "../../utils/format.js";

// Create (organizer/new) and edit (organizer/events/:id/edit) share this form.
export default function EventFormPage() {
  const { id } = useParams();
  const editing = Boolean(id);
  const { data, isPending, error } = useQuery({
    queryKey: ["event", id],
    queryFn: () => api(`/events/${id}`),
    enabled: editing,
  });
  if (editing && isPending) return <Spinner />;
  if (error) return <ErrorBox error={error} />;
  return <EventForm event={data?.event} />;
}

function EventForm({ event }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [form, setForm] = useState(() => ({
    title: event?.title ?? "",
    description: event?.description ?? "",
    venue: event?.venue ?? "",
    eventDate: toLocalInput(event?.eventDate),
    saleStartsAt: toLocalInput(event?.saleStartsAt),
    totalSeats: event?.totalSeats ?? 100,
    price: event?.price ?? 500,
  }));
  const set = (name) => (e) => setForm({ ...form, [name]: e.target.value });

  const save = useMutation({
    mutationFn: () => {
      const body = {
        title: form.title,
        description: form.description,
        venue: form.venue,
        eventDate: new Date(form.eventDate).toISOString(), // local input -> UTC ISO for the API
        totalSeats: Number(form.totalSeats),
        price: Number(form.price),
        ...(form.saleStartsAt && { saleStartsAt: new Date(form.saleStartsAt).toISOString() }),
      };
      if (!event) return api("/events", { method: "POST", body });
      // PATCH only what changed: e.g. editing the title must not resend totalSeats during a live sale.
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

  return (
    <Card className="mx-auto max-w-2xl">
      <Link to="/organizer" className="text-sm text-slate-500 hover:text-slate-800">← My events</Link>
      <h1 className="mt-2 text-2xl font-bold text-slate-900">{event ? "Edit event" : "New event"}</h1>
      <form
        className="mt-6 grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div className="sm:col-span-2"><Field label="Title" required maxLength={150} value={form.title} onChange={set("title")} /></div>
        <label className="block sm:col-span-2">
          <span className="text-sm font-medium text-slate-700">Description</span>
          <textarea
            rows={4}
            maxLength={2000}
            value={form.description}
            onChange={set("description")}
            className="mt-1 block w-full rounded-lg border-0 px-3 py-2 ring-1 ring-slate-300 focus:ring-2 focus:ring-brand-500 focus:outline-none"
          />
        </label>
        <div className="sm:col-span-2"><Field label="Venue" required maxLength={200} value={form.venue} onChange={set("venue")} /></div>
        <Field label="Event date" type="datetime-local" required value={form.eventDate} onChange={set("eventDate")} />
        <Field label="Sale opens" type="datetime-local" value={form.saleStartsAt} onChange={set("saleStartsAt")} hint="Empty = open now" />
        <Field
          label="Total seats"
          type="number"
          min={1}
          max={100000}
          required
          value={form.totalSeats}
          onChange={set("totalSeats")}
          hint={event ? "Once the sale has started, seats can only be added" : undefined}
        />
        <Field label="Price (₹, whole rupees)" type="number" min={0} step={1} required value={form.price} onChange={set("price")} />
        <div className="space-y-3 sm:col-span-2">
          <ErrorBox error={save.error} />
          <Button disabled={save.isPending}>{save.isPending ? "Saving..." : event ? "Save changes" : "Create event"}</Button>
        </div>
      </form>
    </Card>
  );
}
