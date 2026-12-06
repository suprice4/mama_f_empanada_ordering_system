import { ZodError } from "zod";
import { Prisma } from "@/lib/generated/prisma/client";
import { errorResponse } from "@/lib/api-response";

/**
 * Base class for all expected/handled application errors.
 * Thrown from services, never from repositories or route handlers.
 */
export class AppError extends Error {
  public readonly code: string;
  public readonly status: number;

  constructor(message: string, code: string, status: number) {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
    this.status = status;
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Resource not found") {
    super(message, "NOT_FOUND", 404);
  }
}

export class ValidationError extends AppError {
  constructor(message = "Validation failed") {
    super(message, "VALIDATION_ERROR", 400);
  }
}

export class ConflictError extends AppError {
  constructor(message = "Resource conflict") {
    super(message, "CONFLICT", 409);
  }
}

/**
 * 401 — no credentials, or credentials that are not valid.
 *
 * Distinct from ForbiddenError on purpose: 401 means "we do not know who
 * you are, authenticate and retry", 403 means "we know exactly who you
 * are and the answer is still no". Collapsing them makes a real admin
 * debugging a failed login unable to tell a stale token from a missing
 * allowlist entry.
 */
export class UnauthorizedError extends AppError {
  constructor(message = "Authentication required") {
    super(message, "UNAUTHORIZED", 401);
  }
}

/** 403 — authenticated, but not an admin. */
export class ForbiddenError extends AppError {
  constructor(message = "Admin access required") {
    super(message, "FORBIDDEN", 403);
  }
}

/**
 * 500 — the server is missing the configuration it needs to decide
 * whether a caller is an admin.
 *
 * Its own class so the guard can FAIL CLOSED loudly. If the Supabase env
 * vars go missing in production, the only safe behaviour is to refuse
 * every admin request; silently allowing them would turn a deploy typo
 * into an open admin API.
 */
export class AuthConfigError extends AppError {
  constructor(message: string) {
    super(message, "AUTH_NOT_CONFIGURED", 500);
  }
}

/**
 * 429. Carries the seconds until the window resets so handleApiError can
 * emit a Retry-After header.
 *
 * Defined here rather than in lib/rate-limit.ts on purpose: handleApiError
 * below needs to recognise it, and importing from rate-limit.ts would make
 * errors.ts <-> rate-limit.ts circular.
 */
export class RateLimitError extends AppError {
  public readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number) {
    super(
      `Too many requests. Try again in ${retryAfterSeconds} second(s).`,
      "RATE_LIMITED",
      429,
    );
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/**
 * Shared error handler. Every route handler should funnel caught errors
 * through this instead of building its own error response.
 *
 * Usage:
 *   try {
 *     ...
 *   } catch (error) {
 *     return handleApiError(error);
 *   }
 */
export function handleApiError(error: unknown) {
  // Malformed JSON in the request body (thrown by request.json() when the
  // body can't be parsed, e.g. missing quote, trailing comma).
  // Handled here centrally so every route that does `await request.json()`
  // inside its try/catch gets a clean 400 automatically — no per-route
  // wrapper needed. NOTE: this assumes no other code path in the service/
  // repository layer throws a bare SyntaxError for an unrelated reason.
  if (error instanceof SyntaxError) {
    return errorResponse("Invalid JSON in request body", "VALIDATION_ERROR", 400);
  }

  // Zod validation failures (body, query, or param parsing)
  if (error instanceof ZodError) {
    const message = error.issues
      .map((issue) => `${issue.path.join(".") || "value"}: ${issue.message}`)
      .join("; ");
    return errorResponse(message, "VALIDATION_ERROR", 400);
  }

  // Rate limiting: a 429 without Retry-After leaves a well-behaved client
  // guessing. Checked before AppError since it is a subclass.
  if (error instanceof RateLimitError) {
    return errorResponse(error.message, error.code, error.status, {
      "Retry-After": String(error.retryAfterSeconds),
    });
  }

  // Custom application errors thrown from the service layer
  if (error instanceof AppError) {
    return errorResponse(error.message, error.code, error.status);
  }

  // Known Prisma errors we want to surface as clean 4xx responses
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      const target = (error.meta?.target as string[] | undefined)?.join(", ");
      return errorResponse(
        target ? `A record with this ${target} already exists` : "A record with this value already exists",
        "CONFLICT",
        409,
      );
    }
    if (error.code === "P2025") {
      return errorResponse("Record not found", "NOT_FOUND", 404);
    }
  }

  // Anything unexpected: log server-side, never leak internals to the client
  console.error("Unhandled API error:", error);
  return errorResponse("Internal server error", "INTERNAL_ERROR", 500);
}