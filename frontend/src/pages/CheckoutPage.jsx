import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, newIdempotencyKey } from "../api/client.js";
import { useAuth } from "../auth/AuthContext.jsx";
import { Poster } from "../components/Poster.jsx";
import { Ticket } from "../components/Ticket.jsx";
import { Button, Card, ErrorBox, Field, Skeleton } from "../components/ui.jsx";
import { downloadIcs, longDate, mmss, rupees, timeOnly } from "../utils/format.js";

// D86: one Idempotency-Key per payment attempt, kept in sessionStorage per reservation. If the page is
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

// Mock payments use test cards, like real payment providers' sandboxes:
// 4242 4242 4242 4242 succeeds, 4000 0000 0000 0002 is declined (sent as simulateFailure).
const DECLINE_CARD = "4000000000000002";

// Countdown anchored to the SERVER's secondsLeft, not the user's clock (a laptop clock can be minutes off).
function useCountdown(secondsLeft, fetchedAt) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  return secondsLeft - (now - fetchedAt) / 1000;
}

const groups = (digits) => digits.replace(/\D/g, "").slice(0, 16).replace(/(.{4})/g, "$1 ").trim();

export default function CheckoutPage() {
  const { holdId } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [booking, setBooking] = useState(null);
  const [method, setMethod] = useState("card");
  const [card, setCard] = useState({ number: "4242 4242 4242 4242", expiry: "12/30", cvc: "123", name: user?.name ?? "" });
  const [upi, setUpi] = useState("");
  const [formError, setFormError] = useState(null);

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
  const event = eventQuery.data?.event;
  const left = useCountdown(hold?.secondsLeft ?? 0, holdQuery.dataUpdatedAt);

  const pay = useMutation({
    mutationFn: () =>
      api(`/holds/${holdId}/pay`, {
        method: "POST",
        body: { simulateFailure: method === "card" && card.number.replace(/\D/g, "") === DECLINE_CARD },
        headers: { "Idempotency-Key": paymentKey(holdId) },
      }),
    onSuccess: ({ booking }) => {
      sessionStorage.removeItem(keyName(holdId));
      setBooking(booking);
      queryClient.invalidateQueries({ queryKey: ["bookings"] });
      queryClient.invalidateQueries({ queryKey: ["event", booking.event] });
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    onError: (err) => {
      // A decline ends that attempt: the next try is a NEW attempt with a new key.
      // Network errors and "in progress" keep the key, so the retry returns the same booking.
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

  function submit(e) {
    e.preventDefault();
    setFormError(null);
    if (method === "card") {
      if (card.number.replace(/\D/g, "").length < 15) return setFormError("Enter the full card number.");
      if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(card.expiry)) return setFormError("Expiry must look like 12/30.");
      if (!/^\d{3,4}$/.test(card.cvc)) return setFormError("CVC is 3 or 4 digits.");
    } else if (!/^[\w.-]+@[\w]+$/.test(upi)) {
      return setFormError("Enter a UPI ID like name@bank.");
    }
    pay.mutate();
  }

  if (booking && event) return <Confirmation booking={booking} event={event} />;
  if (holdQuery.isPending || (hold && !event)) return <CheckoutSkeleton />;
  if (holdQuery.error) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-center">
        <p className="text-5xl">⌛</p>
        <h1 className="mt-4 text-2xl font-bold">This reservation is no longer active</h1>
        <p className="mt-2 text-zinc-400">It expired, was cancelled, or was already paid for.</p>
        <div className="mt-6 flex justify-center gap-3">
          <Link to="/tickets"><Button variant="secondary">My tickets</Button></Link>
          <Link to="/"><Button>Browse events</Button></Link>
        </div>
      </div>
    );
  }

  const expired = hold.status === "expired" || left <= 0 || pay.error?.code === "HOLD_EXPIRED";
  const urgent = left < 60;
  const busy = pay.isPending || pay.error?.code === "PAYMENT_IN_PROGRESS";

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      {/* Timer banner */}
      <div className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl px-5 py-4 ring-1 ${
        expired ? "bg-white/[0.04] ring-white/10" : urgent ? "bg-red-500/10 ring-red-400/30" : "bg-lime-glow/[0.06] ring-lime-glow/20"
      }`}>
        <p className="flex items-center gap-2.5 font-medium text-white">
          <span className={`size-2.5 rounded-full ${expired ? "bg-zinc-500" : urgent ? "bg-red-400" : "animate-pulse-ring bg-lime-glow"}`} />
          {expired ? "Your reservation expired and the tickets were released." : `${hold.quantity} ticket${hold.quantity > 1 ? "s" : ""} reserved for you`}
        </p>
        {!expired && (
          <p className="text-sm text-zinc-300">
            Complete payment in{" "}
            <span className={`ml-1 rounded-lg px-2 py-1 font-display text-lg font-bold tabular-nums ${urgent ? "bg-red-500 text-white" : "bg-white text-ink-950"}`}>{mmss(left)}</span>
          </p>
        )}
      </div>

      <Steps current={1} />

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_380px]">
        {expired ? (
          <Card className="p-8 text-center">
            <p className="text-5xl">⌛</p>
            <h1 className="mt-4 text-2xl font-bold">Time's up</h1>
            <p className="mt-2 text-zinc-400">You weren't charged. The tickets went back on sale; grab them again if they're still available.</p>
            <Link to={`/events/${hold.eventId}`}><Button className="mt-6">Book again</Button></Link>
          </Card>
        ) : (
          <Card className="relative p-6 sm:p-8">
            {busy && (
              <div className="absolute inset-0 z-10 grid place-items-center rounded-2xl bg-ink-900/90 backdrop-blur-sm">
                <div className="text-center">
                  <span className="mx-auto block size-10 animate-spin rounded-full border-4 border-white/15 border-t-hot-500" />
                  <p className="mt-4 font-semibold text-white">Processing your payment...</p>
                  <p className="mt-1 text-sm text-zinc-400">Please don't close this page.</p>
                </div>
              </div>
            )}
            <h1 className="text-2xl font-bold">Payment</h1>
            <div className="mt-5 grid grid-cols-2 gap-2 rounded-xl bg-white/[0.05] p-1">
              {[["card", "💳 Card"], ["upi", "⚡ UPI"]].map(([key, label]) => (
                <button key={key} type="button" onClick={() => setMethod(key)}
                  className={`h-10 rounded-lg text-sm font-semibold transition ${method === key ? "bg-white text-ink-950" : "text-zinc-300 hover:text-white"}`}>
                  {label}
                </button>
              ))}
            </div>

            <form onSubmit={submit} className="mt-6 space-y-4">
              {method === "card" ? (
                <>
                  <Field label="Card number" inputMode="numeric" autoComplete="cc-number" value={card.number}
                    onChange={(e) => setCard({ ...card, number: groups(e.target.value) })} />
                  <div className="grid grid-cols-2 gap-4">
                    <Field label="Expiry" placeholder="MM/YY" autoComplete="cc-exp" value={card.expiry}
                      onChange={(e) => setCard({ ...card, expiry: e.target.value.replace(/[^\d/]/g, "").slice(0, 5) })} />
                    <Field label="CVC" inputMode="numeric" autoComplete="cc-csc" value={card.cvc}
                      onChange={(e) => setCard({ ...card, cvc: e.target.value.replace(/\D/g, "").slice(0, 4) })} />
                  </div>
                  <Field label="Name on card" autoComplete="cc-name" value={card.name} onChange={(e) => setCard({ ...card, name: e.target.value })} />
                </>
              ) : (
                <Field label="UPI ID" placeholder="yourname@bank" value={upi} onChange={(e) => setUpi(e.target.value.trim())}
                  hint="You'd approve the request in your UPI app. In this demo it succeeds instantly." />
              )}

              <div className="rounded-xl border border-amber-400/20 bg-amber-400/[0.06] px-4 py-3 text-xs leading-relaxed text-amber-200/90">
                <b>Test mode:</b> no real money moves. Card <span className="font-mono">4242 4242 4242 4242</span> pays,
                <span className="font-mono"> 4000 0000 0000 0002</span> is declined.
              </div>

              {formError && <ErrorBox error={{ code: "FORM", message: formError }} />}
              <ErrorBox error={pay.error?.code === "PAYMENT_IN_PROGRESS" ? null : pay.error} />
              <Button className="w-full" size="lg" disabled={busy}>🔒 Pay {rupees(hold.totalAmount)}</Button>
              <p className="text-center text-xs text-zinc-500">Payments are protected: a retry or a double tap never charges you twice.</p>
            </form>
          </Card>
        )}

        <OrderSummary hold={hold} event={event} expired={expired}
          onCancel={() => confirm("Cancel this reservation? Your tickets will go back on sale.") && cancel.mutate()}
          cancelling={cancel.isPending} cancelError={cancel.error} disabled={busy} />
      </div>
    </div>
  );
}

function Steps({ current }) {
  const steps = ["Tickets", "Payment", "E-ticket"];
  return (
    <ol className="mt-6 flex items-center gap-3 text-sm">
      {steps.map((s, i) => (
        <li key={s} className="flex items-center gap-3">
          <span className={`grid size-7 place-items-center rounded-full text-xs font-bold ${
            i < current ? "bg-lime-glow text-ink-950" : i === current ? "bg-brand text-white" : "bg-white/10 text-zinc-500"
          }`}>{i < current ? "✓" : i + 1}</span>
          <span className={i <= current ? "font-medium text-white" : "text-zinc-500"}>{s}</span>
          {i < steps.length - 1 && <span className="h-px w-6 bg-white/15 sm:w-12" />}
        </li>
      ))}
    </ol>
  );
}

function OrderSummary({ hold, event, expired, onCancel, cancelling, cancelError, disabled }) {
  return (
    <aside className="h-fit space-y-4 lg:sticky lg:top-24">
      <Card className="overflow-hidden">
        <div className="flex gap-4 p-5">
          <Poster event={event} variant="plain" className="h-24 w-20 shrink-0 rounded-xl" />
          <div className="min-w-0">
            <p className="font-display text-lg leading-tight font-bold text-white">{event.title}</p>
            <p className="mt-1 text-sm text-zinc-400">{longDate(event.eventDate)}</p>
            <p className="text-sm text-zinc-400">{timeOnly(event.eventDate)} · {event.venue}</p>
          </div>
        </div>
        <div className="space-y-3 border-t border-white/[0.07] p-5 text-sm">
          <Row label={`General admission × ${hold.quantity}`} value={rupees(hold.totalAmount)} />
          <Row label="Booking fee" value="Free" />
          <div className="flex items-end justify-between border-t border-white/[0.07] pt-3">
            <span className="font-semibold text-white">Total</span>
            <span className="font-display text-2xl font-bold text-white">{rupees(hold.totalAmount)}</span>
          </div>
          <p className="text-xs text-zinc-500">Inclusive of all taxes. Price locked when you booked.</p>
        </div>
      </Card>
      {!expired && (
        <button onClick={onCancel} disabled={cancelling || disabled} className="w-full text-center text-sm text-zinc-400 hover:text-white disabled:opacity-40">
          {cancelling ? "Cancelling..." : "Cancel reservation"}
        </button>
      )}
      <ErrorBox error={cancelError} />
    </aside>
  );
}

function Row({ label, value }) {
  return (
    <div className="flex justify-between text-zinc-300">
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}

function Confirmation({ booking, event }) {
  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <Steps current={3} />
      <div className="mt-8 text-center animate-rise">
        <p className="text-5xl">🎉</p>
        <h1 className="mt-3 text-4xl font-bold">You're going!</h1>
        <p className="mt-2 text-zinc-400">Booking confirmed. Your e-ticket is below and on its way to your inbox.</p>
      </div>
      <div className="mt-8 animate-rise" style={{ animationDelay: "120ms" }}>
        <Ticket booking={booking} event={event} />
      </div>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Button variant="secondary" onClick={() => downloadIcs({ title: event.title, venue: event.venue, start: event.eventDate, description: `${booking.quantity} ticket(s), booking ${booking._id}`, uid: booking._id })}>
          📅 Add to calendar
        </Button>
        <Link to="/tickets"><Button>View my tickets</Button></Link>
        <Link to="/"><Button variant="ghost">Browse more events</Button></Link>
      </div>
    </div>
  );
}

function CheckoutSkeleton() {
  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <Skeleton className="h-16" />
      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <Skeleton className="h-96" />
        <Skeleton className="h-64" />
      </div>
    </div>
  );
}
