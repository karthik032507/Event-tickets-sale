import { AppError } from "../utils/AppError.js";

// validate(schema, source) -> middleware that checks req[source] against a zod schema.
// source = "body" (default) or "query".
// Body: req.body is replaced by the clean data (trimmed, lowercased, unknown fields removed).
// Query: Express 5 makes req.query read-only, so the clean data goes to req.validatedQuery.
export const validate =
  (schema, source = "body") =>
  (req, res, next) => {
    const result = schema.safeParse(req[source] ?? {});
    if (!result.success) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "Invalid request data",
        result.error.issues.map((issue) => ({ field: issue.path.join("."), message: issue.message }))
      );
    }
    if (source === "query") req.validatedQuery = result.data;
    else req.body = result.data;
    next();
  };
