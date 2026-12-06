import "dotenv/config";
import { consumeRateLimit, RATE_LIMITS, RateLimitError, getClientKey } from "@/lib/rate-limit";
import { prisma } from "@/lib/prisma";

/**
 * Exercises the limiter directly, including the concurrency case that a
 * read-then-write implementation would get wrong.
 */

let failures = 0;
function check(label: string, ok: boolean, detail = "") {
  if (!ok) failures++;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${label}${detail ? ` -> ${detail}` : ""}`);
}

function req(ip: string): Request {
  return new Request("http://localhost/api/orders", {
    method: "POST",
    headers: { "x-forwarded-for": ip },
  });
}

async function main() {
  console.log("=== verify-rate-limit ===\n");

  console.log("--- client key extraction ---");
  check("first x-forwarded-for entry wins", getClientKey(req("1.2.3.4, 10.0.0.1, 10.0.0.2")) === "1.2.3.4", getClientKey(req("1.2.3.4, 10.0.0.1")));
  check("no header falls back to 'local'", getClientKey(new Request("http://localhost/x")) === "local");
  check("x-real-ip used when no forwarded", getClientKey(new Request("http://localhost/x", { headers: { "x-real-ip": "9.9.9.9" } })) === "9.9.9.9");

  const limit = RATE_LIMITS.createOrder.max;
  console.log(`\n--- sequential: createOrder allows ${limit} then blocks ---`);
  const ipA = `203.0.113.${Math.floor(Math.random() * 250) + 1}`;
  let allowed = 0;
  let blocked = 0;
  let retryAfter = 0;
  for (let i = 0; i < limit + 3; i++) {
    try {
      await consumeRateLimit(req(ipA), "createOrder");
      allowed++;
    } catch (error) {
      if (error instanceof RateLimitError) { blocked++; retryAfter = error.retryAfterSeconds; }
      else throw error;
    }
  }
  check(`exactly ${limit} allowed`, allowed === limit, String(allowed));
  check("the rest blocked", blocked === 3, String(blocked));
  check("RateLimitError carries a positive retryAfter", retryAfter > 0 && retryAfter <= RATE_LIMITS.createOrder.windowSeconds, `${retryAfter}s`);

  console.log("\n--- a different client is unaffected ---");
  const ipB = `198.51.100.${Math.floor(Math.random() * 250) + 1}`;
  let bOk = true;
  try { await consumeRateLimit(req(ipB), "createOrder"); } catch { bOk = false; }
  check("second IP still allowed", bOk);

  console.log("\n--- buckets are independent ---");
  let trackOk = true;
  try { await consumeRateLimit(req(ipA), "trackOrder"); } catch { trackOk = false; }
  check("exhausted createOrder does not block trackOrder for the same IP", trackOk);

  console.log("\n--- concurrency: a read-then-write would over-admit here ---");
  const ipC = `192.0.2.${Math.floor(Math.random() * 250) + 1}`;
  const results = await Promise.all(
    Array.from({ length: limit + 10 }, () =>
      consumeRateLimit(req(ipC), "createOrder").then(() => "ok").catch((e) => (e instanceof RateLimitError ? "blocked" : "error")),
    ),
  );
  const okCount = results.filter((r) => r === "ok").length;
  const errCount = results.filter((r) => r === "error").length;
  check(`exactly ${limit} admitted under ${limit + 10} concurrent calls`, okCount === limit, String(okCount));
  check("no unexpected errors", errCount === 0, String(errCount));

  console.log("\n--- window expiry resets the counter ---");
  // Clear first, so exactly one row exists and there is no ambiguity about
  // which client's row we are backdating. Picking by "count === 1 and
  // recent" matched a different client's row and made this check lie.
  await prisma.rateLimit.deleteMany({});

  const ipD = `203.0.113.${Math.floor(Math.random() * 250) + 1}`;
  // Exhaust the window completely, so "admits again" means something.
  for (let i = 0; i < RATE_LIMITS.createOrder.max; i++) {
    await consumeRateLimit(req(ipD), "createOrder");
  }
  let exhausted = false;
  try { await consumeRateLimit(req(ipD), "createOrder"); } catch { exhausted = true; }
  check("window is exhausted before backdating", exhausted);

  const keyRows = await prisma.rateLimit.findMany({ select: { key: true, count: true, windowStart: true } });
  check("exactly one row under test", keyRows.length === 1, String(keyRows.length));
  const target = keyRows[0];
  if (target) {
    // Backdate the window past its length, simulating the passage of time.
    // count is left at whatever it reached, so a reset to 1 proves the
    // CASE expression fired rather than a plain increment.
    await prisma.rateLimit.update({
      where: { key: target.key },
      data: { windowStart: new Date(Date.now() - (RATE_LIMITS.createOrder.windowSeconds + 60) * 1000) },
    });
    let resetOk = true;
    try { await consumeRateLimit(req(ipD), "createOrder"); } catch { resetOk = false; }
    const after = await prisma.rateLimit.findUniqueOrThrow({ where: { key: target.key } });
    check("expired window admits again", resetOk);
    check("count restarted at 1, not max+1", after.count === 1, String(after.count));
  }

  console.log("\n--- stored keys are not recoverable addresses ---");
  const stored = await prisma.rateLimit.findMany({ select: { key: true } });
  check("no row key contains a raw IP", !stored.some((r) => /\d+\.\d+\.\d+\.\d+/.test(r.key)));
  check("keys are sha256 hex", stored.every((r) => /^[0-9a-f]{64}$/.test(r.key)));

  console.log("\n--- cleanup ---");
  const removed = await prisma.rateLimit.deleteMany({});
  console.log(`        cleared ${removed.count} rate-limit rows`);

  console.log(`\n=== ${failures === 0 ? "all checks passed" : `${failures} FAILURES`} ===`);
  process.exitCode = failures === 0 ? 0 : 1;
}

main()
  .catch((e) => { console.error("verify-rate-limit failed:", e); process.exit(1); })
  .finally(() => prisma.$disconnect());
