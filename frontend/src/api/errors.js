// D89: the backend sends a machine-readable code with every error; the UI maps it to friendly text.
// Unknown codes fall back to the backend's own message.
const MESSAGES = {
  // auth
  INVALID_CREDENTIALS: "Wrong email or password.",
  EMAIL_TAKEN: "An account with this email already exists. Try logging in.",
  UNAUTHENTICATED: "Please log in first.",
  FORBIDDEN: "You don't have permission to do that.",
  // holds
  SOLD_OUT: "Sold out right now. Seats from unpaid holds come back within 5 minutes, so check again soon.",
  NOT_ENOUGH_SEATS: (e) => `Only ${e.details?.seatsLeft} seat(s) left. Pick fewer seats.`,
  HOLD_EXISTS: "You already have seats on hold for this event.",
  SALE_NOT_STARTED: "The sale hasn't started yet.",
  EVENT_ENDED: "This event has already taken place.",
  HOLD_NOT_FOUND: "This hold no longer exists: it expired, was cancelled or was already paid.",
  HOLD_EXPIRED: "Your 5 minutes ran out and the seats were released. You can try to hold them again.",
  // payment
  PAYMENT_FAILED: "Your payment was declined. Your seats are still held, you can try again.",
  PAYMENT_IN_PROGRESS: "Your payment is still being processed...",
  HOLD_ALREADY_PAID: "This hold is already paid. Check My bookings.",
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
  if (err.code === "VALIDATION_ERROR" && err.details?.length) {
    return err.details.map((d) => (d.field ? `${d.field}: ${d.message}` : d.message)).join(" · ");
  }
  const m = MESSAGES[err.code];
  if (typeof m === "function") return m(err);
  return m ?? err.message ?? "Something went wrong.";
}
