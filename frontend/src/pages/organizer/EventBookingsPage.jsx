import { useState } from "react";
import { Link, useParams } from "react-router";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { api } from "../../api/client.js";
import { Button, Card, ErrorBox, Spinner } from "../../components/ui.jsx";
import { dateTime, rupees } from "../../utils/format.js";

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
    <div>
      <Link to="/organizer" className="text-sm text-slate-500 hover:text-slate-800">← My events</Link>
      <h1 className="mt-2 text-3xl font-bold text-slate-900">Bookings</h1>
      <p className="mt-1 mb-6 text-slate-500">{event.data?.event.title}</p>
      <ErrorBox error={error} />
      {isPending ? (
        <Spinner />
      ) : data && (
        <>
          <p className="mb-3 text-sm text-slate-500">{data.total} booking(s)</p>
          {data.bookings.length > 0 && (
            <Card className="overflow-x-auto p-0">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs text-slate-500 uppercase">
                  <tr>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Booked</th>
                    <th className="px-4 py-3 text-right">Tickets</th>
                    <th className="px-4 py-3 text-right">Paid</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.bookings.map((b) => (
                    <tr key={b._id}>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">{b.user?.name}</p>
                        <p className="text-slate-500">{b.user?.email}</p>
                      </td>
                      <td className="px-4 py-3 text-slate-500">{dateTime(b.createdAt)}</td>
                      <td className="px-4 py-3 text-right">{b.quantity}</td>
                      <td className="px-4 py-3 text-right">{rupees(b.totalAmount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
          {data.totalPages > 1 && (
            <div className="mt-6 flex items-center justify-center gap-3">
              <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
              <span className="text-sm text-slate-500">Page {page} of {data.totalPages}</span>
              <Button variant="secondary" disabled={page >= data.totalPages} onClick={() => setPage(page + 1)}>Next</Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
