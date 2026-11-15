import { useState } from "react";
import { Link } from "react-router";
import { useMutation, useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { api } from "../../api/client.js";
import { Button, Card, ErrorBox, Spinner } from "../../components/ui.jsx";
import { dateTime, rupees } from "../../utils/format.js";

export default function OrganizerPage() {
  const [page, setPage] = useState(1);
  const queryClient = useQueryClient();
  const { data, isPending, error } = useQuery({
    queryKey: ["my-events", page],
    queryFn: () => api(`/events/mine?page=${page}&limit=20`),
    placeholderData: keepPreviousData,
  });
  const remove = useMutation({
    mutationFn: (id) => api(`/events/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["my-events"] });
      queryClient.invalidateQueries({ queryKey: ["events"] });
    },
  });

  return (
    <div>
      <div className="mb-6 flex items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">My events</h1>
          <p className="mt-1 text-slate-500">Sold = paid bookings. Left = live count, also minus seats on hold right now.</p>
        </div>
        <Link to="/organizer/new"><Button>+ New event</Button></Link>
      </div>
      <ErrorBox error={error ?? remove.error} />
      {isPending ? (
        <Spinner />
      ) : data.events.length === 0 ? (
        <Card className="text-center text-slate-500">No events yet. Create your first one.</Card>
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-3">Event</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3 text-right">Price</th>
                <th className="px-4 py-3 text-right">Sold</th>
                <th className="px-4 py-3 text-right">Left</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.events.map((e) => (
                <tr key={e._id}>
                  <td className="px-4 py-3 font-medium text-slate-900">
                    <Link to={`/events/${e._id}`} className="hover:text-brand-600">{e.title}</Link>
                  </td>
                  <td className="px-4 py-3 text-slate-500">{dateTime(e.eventDate)}</td>
                  <td className="px-4 py-3 text-right">{rupees(e.price)}</td>
                  <td className="px-4 py-3 text-right">{e.soldSeats} / {e.totalSeats}</td>
                  <td className="px-4 py-3 text-right">{e.seatsLeft}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <Link to={`/organizer/events/${e._id}/bookings`} className="mr-3 text-brand-600 hover:underline">Bookings</Link>
                    <Link to={`/organizer/events/${e._id}/edit`} className="mr-3 text-brand-600 hover:underline">Edit</Link>
                    <button
                      className="text-red-600 hover:underline disabled:opacity-50"
                      disabled={remove.isPending}
                      onClick={() => confirm(`Delete "${e.title}"? This can't be undone.`) && remove.mutate(e._id)}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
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
