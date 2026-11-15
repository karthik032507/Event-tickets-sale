import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, newIdempotencyKey } from "../api/client.js";
import { Button, Card, ErrorBox, Spinner } from "../components/ui.jsx";
import { dateTime, mmss, rupees } from "../utils/format.js";

// D86: one Idempotency-Key per payment attempt, kept in sessionStorage per hold. If the page is
// refreshed while a payment is in flight, the retry sends the SAME key and gets the same booking back.
const keyName = (holdId) => `pay-key:${holdId}`;
function paymentKey(holdId) {
  let key = sessionStorage.getItem(keyName(holdId));
  if (!key) {
    key = newIdempotencyKey();
    sessionStorage.setItem(keyName(holdId), key);
  }
  return key;
}

// Countdown anchored to the SERVER's secondsLeft (D86), not to the user's clock: a laptop clock
// that is 2 minutes off would otherwise show the wrong time left.
function useCountdown(secondsLeft, fetchedAt) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  return secondsLeft - (now - fetchedAt) / 1000;
}

export default function CheckoutPage() {
  const { holdId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [simulateFailure, setSimulateFailure] = useState(false);
  const [booking, setBooking] = useState(null);

  const holdQuery = useQuery({
    queryKey: ["hold", holdId],
    queryFn: () => api(`/holds/${holdId}`),
    enabled: !booking,
    refetchOnWindowFocus: false,
  });
  const hold = holdQuery.data?.hold;
  const eventQuery = useQuery({
    queryKey: ["event", hold?.eventId],
    queryFn: () => api(`/events/${hold.eventId}`),
    enabled: Boolean(hold),
  });
  const left = useCountdown(hold?.secondsLeft ?? 0, holdQuery.dataUpdatedAt);

  const pay = useMutation({
    mutationFn: () =>
      api(`/holds/${holdId}/pay`, {
        method: "POST",
        body: { simulateFailure },
        headers: { "Idempotency-Key": paymentKey(holdId) },
      }),
    onSuccess: ({ booking }) => {
      sessionStorage.removeItem(keyName(holdId));
      setBooking(booking);
      queryClient.invalidateQueries({ queryKey: ["bookings"] });
      queryClient.invalidateQueries({ queryKey: ["event", booking.event] });
    },
    onError: (err) => {
      // A declined card is a finished attempt: the next click is a NEW attempt with a new key.
      // (Network errors and 409 "in progress" keep the key: that retry must return the same booking.)
      if (err.code === "PAYMENT_FAILED") sessionStorage.removeItem(keyName(holdId));
      if (err.code === "PAYMENT_IN_PROGRESS") setTimeout(() => pay.mutate(), 1500);
      if (err.code === "HOLD_EXPIRED") holdQuery.refetch();
    },
  });

  const cancel = useMutation({
    mutationFn: () => api(`/holds/${holdId}`, { method: "DELETE" }),
    onSuccess: () => {
      sessionStorage.removeItem(keyName(holdId));
      navigate(hold ? `/events/${hold.eventId}` : "/");
    },
  });

  if (booking) {
    return (
      <Card className="mx-auto max-w-lg text-center">
        <p className="text-5xl">🎉</p>
        <h1 className="mt-3 text-2xl font-bold text-slate-900">You're going!</h1>
        <p className="mt-2 text-slate-600">
          {booking.quantity} ticket(s), {rupees(booking.totalAmount)} paid. A confirmation email is on its way.
        </p>
        <p className="mt-1 text-xs text-slate-400">Booking {booking._id}</p>
        <Link to="/bookings"><Button className="mt-6">View my bookings</Button></Link>
      </Card>
    );
  }
  if (holdQuery.isPending) return <Spinner />;
  if (holdQuery.error) {
    return (
      <Card className="mx-auto max-w-lg space-y-4">
        <ErrorBox error={holdQuery.error} />
        <div className="flex gap-3">
          <Link to="/bookings"><Button variant="secondary">My bookings</Button></Link>
          <Link to="/"><Button variant="secondary">Browse events</Button></Link>
        </div>
      </Card>
    );
  }

  const event = eventQuery.data?.event;
  const expired = hold.status === "expired" || left <= 0 || pay.error?.code === "HOLD_EXPIRED";
  const urgent = left < 60;

  return (
    <Card className="mx-auto max-w-lg">
      <h1 className="text-2xl font-bold text-slate-900">Checkout</h1>
      {event && (
        <p className="mt-1 text-slate-500">{event.title} · {dateTime(event.eventDate)} · {event.venue}</p>
      )}

      <div className={`mt-6 rounded-xl p-4 text-center ${expired ? "bg-slate-100" : urgent ? "bg-red-50" : "bg-brand-50"}`}>
        {expired ? (
          <p className="font-semibold text-slate-600">Time's up: the seats were released.</p>
        ) : (
          <>
            <p className="text-sm text-slate-600">Your seats are held for</p>
            <p className={`text-4xl font-bold tabular-nums ${urgent ? "text-red-600" : "text-brand-700"}`}>{mmss(left)}</p>
          </>
        )}
      </div>

      <dl className="mt-6 space-y-2 text-sm">
        <div className="flex justify-between"><dt className="text-slate-500">Seats</dt><dd>{hold.quantity} × {rupees(hold.unitPrice)}</dd></div>
        <div className="flex justify-between text-base font-semibold"><dt>Total</dt><dd>{rupees(hold.totalAmount)}</dd></div>
      </dl>
      <p className="mt-1 text-xs text-slate-400">Price locked when you held the seats.</p>

      {expired ? (
        <Link to={`/events/${hold.eventId}`}><Button className="mt-6 w-full">Try again</Button></Link>
      ) : (
        <div className="mt-6 space-y-3">
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" checked={simulateFailure} onChange={(e) => setSimulateFailure(e.target.checked)} />
            Demo: simulate a declined card
          </label>
          <ErrorBox error={pay.error?.code === "PAYMENT_IN_PROGRESS" ? null : pay.error} />
          <Button className="w-full" disabled={pay.isPending || pay.error?.code === "PAYMENT_IN_PROGRESS"} onClick={() => pay.mutate()}>
            {pay.isPending || pay.error?.code === "PAYMENT_IN_PROGRESS" ? "Processing payment..." : `Pay ${rupees(hold.totalAmount)} (mock)`}
          </Button>
          <Button variant="secondary" className="w-full" disabled={pay.isPending || cancel.isPending} onClick={() => cancel.mutate()}>
            Release seats
          </Button>
          <ErrorBox error={cancel.error} />
        </div>
      )}
    </Card>
  );
}
