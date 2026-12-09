/**
 * Checks lib/api-client.ts — envelope unwrapping and checkout error mapping.
 *
 *   npx tsx scripts/verify-api-client.ts
 *
 * No database, no browser, no dev server: `fetch` is stubbed, so each case
 * is an exact response the real routes can produce. The envelopes below
 * are copied from lib/api-response.ts and the error codes from
 * lib/errors.ts, so if either changes shape these assertions should fail.
 */
import {
  API_CODES,
  apiGet,
  apiPost,
  checkoutErrorMessage,
} from "../lib/api-client";

let passed = 0;
let failed = 0;

function check(label: string, ok: boolean, detail = "") {
  if (ok) {
    passed++;
    console.log(`  PASS  ${label}${detail ? ` -> ${detail}` : ""}`);
  } else {
    failed++;
    console.log(`  FAIL  ${label}${detail ? ` -> ${detail}` : ""}`);
  }
}

/** Replaces fetch with one canned response. */
function stubFetch(
  status: number,
  body: unknown,
  { malformed = false }: { malformed?: boolean } = {},
) {
  globalThis.fetch = (async () => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => {
      if (malformed) throw new SyntaxError("Unexpected token < in JSON");
      return body;
    },
  })) as unknown as typeof fetch;
}

/** Replaces fetch with one that rejects, as it does when offline. */
function stubNetworkFailure() {
  globalThis.fetch = (async () => {
    throw new TypeError("fetch failed");
  }) as unknown as typeof fetch;
}

async function main() {
  console.log("\n=== unwrapping the envelope ===");
  {
    stubFetch(201, {
      success: true,
      data: { id: "abc", orderNumber: "MFE-000068", totalAmount: 900 },
    });
    const result = await apiPost<{ orderNumber: string }>("/api/orders", {});
    check("a 201 is ok", result.ok);
    check(
      "data is unwrapped out of the envelope",
      result.ok && result.data.orderNumber === "MFE-000068",
      result.ok ? result.data.orderNumber : "",
    );
  }

  console.log("\n=== the failures checkout actually has to handle ===");
  {
    // Exactly what orderService.createOrder throws when the row lock finds
    // the slot at capacity.
    stubFetch(409, {
      success: false,
      error: { message: "This time slot is fully booked", code: "CONFLICT" },
    });
    const full = await apiPost("/api/orders", {});
    check("slot full is not ok", !full.ok);
    check(
      "the code survives",
      !full.ok && full.code === API_CODES.conflict,
      !full.ok ? full.code : "",
    );
    check("the status survives", !full.ok && full.status === 409);

    const mapped = checkoutErrorMessage({
      status: 409,
      code: "CONFLICT",
      message: "This time slot is fully booked",
    });
    check(
      "a full slot tells the customer their cart is safe",
      mapped.message.includes("cart is safe"),
    );
    check("a full slot refetches the slots", mapped.refetchSlots);
    check("a full slot is recoverable", mapped.recoverable);
  }

  {
    stubFetch(404, {
      success: false,
      error: { message: "Time slot not found", code: "NOT_FOUND" },
    });
    const gone = await apiPost("/api/orders", {});
    check("a vanished slot is a 404", !gone.ok && gone.status === 404);
    const mapped = checkoutErrorMessage({
      status: 404,
      code: "NOT_FOUND",
      message: "Time slot not found",
    });
    check("a vanished slot refetches the slots", mapped.refetchSlots);
  }

  {
    const mapped = checkoutErrorMessage({
      status: 400,
      code: "VALIDATION_ERROR",
      message: 'Product "Beef Empanada" is not available',
    });
    check(
      "an unavailable product keeps the API's own wording",
      mapped.message === 'Product "Beef Empanada" is not available',
      mapped.message,
    );
    check("an unavailable product does not refetch the slots", !mapped.refetchSlots);
  }

  {
    const mapped = checkoutErrorMessage({
      status: 429,
      code: "RATE_LIMITED",
      message: "Too many requests",
    });
    check(
      "rate limiting is NOT recoverable, so the form stops offering a retry",
      !mapped.recoverable,
    );
  }

  console.log("\n=== responses that are not the envelope ===");
  {
    stubFetch(500, "<html>500</html>", { malformed: true });
    const result = await apiPost("/api/orders", {});
    check(
      "an HTML error page becomes BAD_RESPONSE, not a crash",
      !result.ok && result.code === "BAD_RESPONSE",
      !result.ok ? result.code : "",
    );
  }

  {
    stubFetch(500, { oops: true });
    const result = await apiGet("/api/time-slots");
    check(
      "a body with no error object falls back to the status",
      !result.ok && result.code === "HTTP_500",
      !result.ok ? result.code : "",
    );
    check(
      "and still carries a message a customer can read",
      !result.ok && result.message.length > 0,
    );
  }

  {
    stubNetworkFailure();
    const result = await apiPost("/api/orders", {});
    check(
      "being offline is a result, not a thrown error",
      !result.ok && result.code === "NETWORK_ERROR",
      !result.ok ? result.code : "",
    );
    check(
      "offline is recoverable — retrying is the right advice",
      checkoutErrorMessage({
        status: 0,
        code: "NETWORK_ERROR",
        message: "x",
      }).recoverable,
    );
  }

  {
    const mapped = checkoutErrorMessage({
      status: 500,
      code: "SOMETHING_NEW",
      message: "internal detail that must not be shown",
    });
    check(
      "an unknown code does not leak the server's message",
      !mapped.message.includes("internal detail"),
      mapped.message,
    );
  }

  console.log(`\n=== ${passed} passed, ${failed} failed ===\n`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
