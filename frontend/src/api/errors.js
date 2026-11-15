// D89: the backend sends a machine-readable code with every error; the UI maps it to friendly text.
// Unknown codes fall back to the backend's own message.
const MESSAGES = {
  // auth
  INVALID_CREDENTIALS: "Wrong email or password.",
  EMAIL_TAKEN: "An account with this email already exists. Try logging in.",
  UNAUTHENTICATED: "Please log in first.",
  FORBIDDEN: "You don't have permission to do that.",
  // reservations (the API calls them holds)
  SOLD_OUT: "Sold out right now. Unpaid reservations are released after 5 minutes, so check back soon.",
  NOT_ENOUGH_SEATS: (e) => `Only ${e.details?.seatsLeft} ticket(s) left. Choose fewer tickets.`,
  HOLD_EXISTS: "You already have tickets reserved for this event.",
  SALE_NOT_STARTED: "Bookings haven't opened yet.",
  EVENT_ENDED: "This event has already taken place.",
  HOLD_NOT_FOUND: "This reservation is no longer active: it expired, was cancelled or was already paid.",
  HOLD_EXPIRED: "Time's up: your reservation expired and the tickets were released. You weren't charged.",
  // payment
  PAYMENT_FAILED: "Your card was declined. Your tickets are still reserved, so try again or use another method.",
  PAYMENT_IN_PROGRESS: "Your payment is still being processed...",
  HOLD_ALREADY_PAID: "This booking is already paid. Find it in My tickets.",
  SEATS_UNAVAILABLE: "Sorry, these seats are no longer available. Your payment was refunded.",
  IDEMPOTENCY_KEY_REUSED: "Something went wrong with this payment attempt. Please reload the page.",
  // infrastructure
  BOOKING_UNAVAILABLE: "Booking is temporarily unavailable. Please try again in a moment.",
  RATE_LIMITED: (e) => `Too many attempts. Try again in ${e.retryAfter ?? "a few"} seconds.`,
  // organizer
  SALE_IN_PROGRESS: "The sale has started: seats can only be added now, not removed.",
  SEATS_BELOW_SOLD: "Total seats can't be lower than the seats already sold.",
  EVENT_HAS_BOOKINGS: "This event has bookings, so it can't be deleted.",
  EVENT_HAS_HOLDS: "People are holding seats for this event right now, so it can't be deleted.",
  EVENT_NOT_FOUND: "Event not found.",
};

export function errorMessage(err) {
  if (!err) return "";
  if (err.code === "FORM") return err.message; // client-side form check
  if (err.status === undefined && err.code === "UNKNOWN") return "Can't reach the server. Check your connection.";
  if (err.code === "VALIDATION_ERROR" && err.details?.length) {
    return err.details.map((d) => (d.field ? `${d.field}: ${d.message}` : d.message)).join(" · ");
  }
  const m = MESSAGES[err.code];
  if (typeof m === "function") return m(err);
  return m ?? err.message ?? "Something went wrong.";
}
