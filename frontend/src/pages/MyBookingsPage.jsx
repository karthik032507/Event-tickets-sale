import { useState } from "react";
import { Link } from "react-router";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { api } from "../api/client.js";
import { Badge, Button, Card, ErrorBox, Spinner } from "../components/ui.jsx";
import { dateTime, rupees, shortDate } from "../utils/format.js";

export default function MyBookingsPage() {
  const [page, setPage] = useState(1);
  const { data, isPending, error } = useQuery({
    queryKey: ["bookings", page],
    queryFn: () => api(`/bookings/mine?page=${page}&limit=10`),
    placeholderData: keepPreviousData,
  });

  if (isPending) return <Spinner />;
  return (
    <div>
      <h1 className="mb-6 text-3xl font-bold text-slate-900">My bookings</h1>
      <ErrorBox error={error} />
      {data?.bookings.length === 0 && (
        <Card className="text-center text-slate-500">
          No bookings yet. <Link to="/" className="font-semibold text-brand-600">Find an event →</Link>
        </Card>
      )}
      <div className="space-y-3">
        {data?.bookings.map((b) => {
          const past = new Date(b.event?.eventDate) < Date.now();
          return (
            <Card key={b._id} className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <Link to={`/events/${b.event?._id}`} className="font-semibold text-slate-900 hover:text-brand-600">{b.event?.title}</Link>
                <p className="text-sm text-slate-500">{dateTime(b.event?.eventDate)} · {b.event?.venue}</p>
                <p className="mt-1 text-xs text-slate-400">Booked {shortDate(b.createdAt)} · {b._id}</p>
              </div>
              <div className="text-right">
                <p className="font-semibold">{b.quantity} ticket(s) · {rupees(b.totalAmount)}</p>
                <div className="mt-1 flex justify-end gap-2">
                  {past ? <Badge>Past</Badge> : <Badge tone="green">Confirmed</Badge>}
                  {b.confirmationSentAt ? <Badge>Email sent</Badge> : <Badge tone="amber">Email pending</Badge>}
                </div>
              </div>
            </Card>
          );
        })}
      </div>
      {data?.totalPages > 1 && (
        <div className="mt-6 flex items-center justify-center gap-3">
          <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
          <span className="text-sm text-slate-500">Page {page} of {data.totalPages}</span>
          <Button variant="secondary" disabled={page >= data.totalPages} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      )}
    </div>
  );
}
