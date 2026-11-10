// An expected, "known" error that we throw on purpose (sold out, not found, forbidden...).
// The error handler turns it into: { error: { code, message, details } } with this status.
export class AppError extends Error {
  constructor(statusCode, code, message, details) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode; // HTTP status, e.g. 409
    this.code = code; // machine-readable, e.g. "SOLD_OUT"
    this.details = details; // optional extra info, e.g. validation issues
  }
}
