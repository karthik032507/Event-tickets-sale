import { useState } from "react";
import { Link, useParams } from "react-router";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { api } from "../../api/client.js";
import { Button, Card, EmptyState, ErrorBox, Skeleton } from "../../components/ui.jsx";
import { dateTime, rupees, shortId } from "../../utils/format.js";

export default function EventBookingsPage() {
  const { id } = useParams();
  const [page, setPage] = useState(1);
  const event = useQuery({ queryKey: ["event", id], queryFn: () => api(`/events/${id}`) });
  const { data, isPending, error } = useQuery({
    queryKey: ["event-bookings", id, page],
    queryFn: () => api(`/events/${id}/bookings?page=${page}&limit=20`),
    placeholderData: keepPreviousData,
  });

  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <Link to="/organizer" className="text-sm text-zinc-400 hover:text-white">← Dashboard</Link>
      <h1 className="mt-2 text-4xl font-bold">Attendees</h1>
      <p className="mt-1 text-zinc-400">{event.data?.event.title}</p>
      <ErrorBox error={error} className="mt-6" />

      {isPending ? (
        <Skeleton className="mt-8 h-64" />
      ) : data.bookings.length === 0 ? (
        <div className="mt-8"><EmptyState icon="🪑" title="No bookings yet">Paid bookings appear here instantly.</EmptyState></div>
      ) : (
        <Card className="mt-8 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-white/[0.07] text-xs tracking-wide text-zinc-500 uppercase">
              <tr>
                <th className="px-5 py-3.5 font-semibold">Attendee</th>
                <th className="px-5 py-3.5 font-semibold">Booked</th>
                <th className="px-5 py-3.5 font-semibold">Booking</th>
                <th className="px-5 py-3.5 text-right font-semibold">Tickets</th>
                <th className="px-5 py-3.5 text-right font-semibold">Paid</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {data.bookings.map((b) => (
                <tr key={b._id} className="hover:bg-white/[0.02]">
                  <td className="px-5 py-3.5">
                    <p className="font-medium text-white">{b.user?.name}</p>
                    <p className="text-zinc-500">{b.user?.email}</p>
                  </td>
                  <td className="px-5 py-3.5 text-zinc-400">{dateTime(b.createdAt)}</td>
                  <td className="px-5 py-3.5 font-mono text-zinc-400">{shortId(b._id)}</td>
                  <td className="px-5 py-3.5 text-right text-white">{b.quantity}</td>
                  <td className="px-5 py-3.5 text-right font-semibold text-white">{rupees(b.totalAmount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {data?.totalPages > 1 && (
        <div className="mt-6 flex items-center justify-center gap-3">
          <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
          <span className="text-sm text-zinc-400">Page {page} of {data.totalPages}</span>
          <Button variant="secondary" size="sm" disabled={page >= data.totalPages} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      )}
    </div>
  );
}
