/**
 * The browser's side of the API envelope.
 *
 * Every route answers `{ success: true, data }` or
 * `{ success: false, error: { message, code } }` (lib/api-response.ts), so
 * unwrapping that belongs in one place rather than in every component.
 *
 * It returns a result object and **never throws for a failed request**.
 * That is the deliberate choice here, and it is the opposite of the Spring
 * instinct: there, a 409 is an exception and an @ExceptionHandler turns it
 * into a response. On this side a 409 is not exceptional at all — "that
 * time slot filled up while you were typing" is a normal thing to happen
 * at checkout, and the form has to redraw itself and let the customer pick
 * again. Modelling that as a thrown error would put ordinary flow in a
 * catch block and make it easy to forget a case.
 *
 * A thrown error is reserved for what genuinely is one: the network being
 * gone, or a response that is not the envelope at all.
 */

/** Discriminated on `ok`, so TypeScript forces both branches to be handled. */
export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; code: string; message: string };

type ErrorEnvelope = { error?: { message?: unknown; code?: unknown } };

/** Codes the routes actually return, for exhaustive handling at call sites. */
export const API_CODES = {
  validation: "VALIDATION_ERROR",
  notFound: "NOT_FOUND",
  conflict: "CONFLICT",
  rateLimited: "RATE_LIMITED",
  unauthorized: "UNAUTHORIZED",
} as const;

async function request<T>(
  path: string,
  init?: RequestInit,
): Promise<ApiResult<T>> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers: { "Content-Type": "application/json", ...init?.headers },
    });
  } catch {
    // fetch rejects only on a network-level failure, never on a 4xx/5xx.
    // Reported as a result rather than rethrown, so a call site still has
    // exactly two branches to handle.
    return {
      ok: false,
      status: 0,
      code: "NETWORK_ERROR",
      message: "Could not reach the server. Check your connection and try again.",
    };
  }

  // A 500 from an uncaught error, or a proxy page, will not be JSON at all.
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return {
      ok: false,
      status: response.status,
      code: "BAD_RESPONSE",
      message: "The server returned something unexpected. Please try again.",
    };
  }

  if (response.ok) {
    return { ok: true, data: (body as { data: T }).data };
  }

  const envelope = (body ?? {}) as ErrorEnvelope;
  return {
    ok: false,
    status: response.status,
    // Falling back on the status rather than trusting the body to be
    // well-formed: an error path is exactly where a malformed response is
    // most likely, and a missing code must not become `undefined` in a
    // switch.
    code:
      typeof envelope.error?.code === "string"
        ? envelope.error.code
        : `HTTP_${response.status}`,
    message:
      typeof envelope.error?.message === "string"
        ? envelope.error.message
        : "Something went wrong. Please try again.",
  };
}

export function apiGet<T>(path: string): Promise<ApiResult<T>> {
  return request<T>(path, { method: "GET" });
}

export function apiPost<T>(path: string, body: unknown): Promise<ApiResult<T>> {
  return request<T>(path, { method: "POST", body: JSON.stringify(body) });
}

/**
 * Turns a failed checkout into something a customer can act on.
 *
 * The API's messages are written for a developer reading a log. These are
 * written for someone holding a phone who wants empanadas, and each one
 * says what to do next rather than only what went wrong.
 *
 * `recoverable` means the customer can fix it on this page. Where it is
 * false, the form should stop offering a retry that cannot succeed.
 */
export function checkoutErrorMessage(failure: {
  status: number;
  code: string;
  message: string;
}): { message: string; recoverable: boolean; refetchSlots: boolean } {
  switch (failure.code) {
    case API_CODES.conflict:
      // The normal case, not the edge case: slots have a maxOrders and
      // someone else can take the last place mid-form.
      return {
        message:
          "That time slot just filled up. Please pick another one — your cart is safe.",
        recoverable: true,
        refetchSlots: true,
      };

    case API_CODES.notFound:
      // The slot was deleted by the shop while the form was open.
      return {
        message:
          "That time slot is no longer offered. Please pick another one.",
        recoverable: true,
        refetchSlots: true,
      };

    case API_CODES.validation:
      // Covers both a genuinely invalid form and a product going
      // unavailable mid-checkout, so the API's own wording is kept — it
      // is the only thing that distinguishes them.
      return {
        message: failure.message,
        recoverable: true,
        refetchSlots: false,
      };

    case API_CODES.rateLimited:
      return {
        message:
          "Too many attempts. Please wait a minute and try again.",
        recoverable: false,
        refetchSlots: false,
      };

    case "NETWORK_ERROR":
      return { message: failure.message, recoverable: true, refetchSlots: false };

    default:
      return {
        message:
          "We could not place your order. Please try again, or message us to order directly.",
        recoverable: true,
        refetchSlots: false,
      };
  }
}
