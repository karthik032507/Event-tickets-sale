import { env } from "../config/env.js";
import { AppError } from "../utils/AppError.js";

const isDev = env.NODE_ENV === "development";

// No route matched: turn it into a normal 404 error.
export function notFound(req, res, next) {
  next(new AppError(404, "NOT_FOUND", `Route ${req.method} ${req.originalUrl} not found`));
}

// Express knows this is the error handler because it has 4 arguments.
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  // Malformed JSON body (thrown by express.json()) is the client's fault, not ours.
  if (err.type === "entity.parse.failed") {
    err = new AppError(400, "INVALID_JSON", "Request body is not valid JSON");
  }
  // A malformed id like /users/abc (Mongoose can't turn it into an ObjectId).
  if (err.name === "CastError") {
    err = new AppError(400, "INVALID_ID", `Invalid ${err.path}`);
  }

  const known = err instanceof AppError;
  const statusCode = known ? err.statusCode : 500;

  if (known) {
    req.log.debug({ code: err.code }, err.message);
  } else {
    // Unexpected bug: log the full error, but don't reveal internals to the client.
    req.log.error({ err }, "Unhandled error");
  }

  res.status(statusCode).json({
    error: {
      code: known ? err.code : "INTERNAL_ERROR",
      message: known || isDev ? err.message : "Something went wrong",
      ...(known && err.details && { details: err.details }),
      ...(isDev && { stack: err.stack }), // stack traces only in development (D26)
    },
  });
}
