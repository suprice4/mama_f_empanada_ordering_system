import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { RateLimitError } from "@/lib/errors";

// RateLimitError lives in lib/errors.ts beside the other AppErrors, so
// handleApiError can attach a Retry-After header without a circular
// import back into this module. Re-exported for convenience.
export { RateLimitError };

export type RateLimitRule = {
  /** Window length in seconds. */
  windowSeconds: number;
  /** Requests permitted per window, per client. */
  max: number;
};

/**
 * Limits for the public, unauthenticated routes.
 *
 * Deliberately generous: a family ordering several boxes from one house,
 * or a whole barangay behind one mobile NAT, must not be locked out. The
 * point is to stop a script hammering the endpoint, not to ration real
 * customers.
 */
export const RATE_LIMITS = {
  /** Placing an order writes several rows and books slot capacity. */
  createOrder: { windowSeconds: 600, max: 10 } satisfies RateLimitRule,
  /** Reference submission is cheap but writes an attempt row each time. */
  submitPaymentReference: { windowSeconds: 600, max: 20 } satisfies RateLimitRule,
  /** Tracking is read-only, but enumerable; this blunts bulk scraping. */
  trackOrder: { windowSeconds: 60, max: 30 } satisfies RateLimitRule,
} as const;

/**
 * Best-effort client address.
 *
 * x-forwarded-for is set by Vercel's proxy, and its FIRST entry is the
 * client; later entries are proxies and are attacker-controllable. Locally
 * there is no such header, so everything collapses to "local", which is
 * correct for dev — one developer is one client.
 *
 * A spoofed header can still rotate the key, so this is a speed bump, not
 * an identity. Real abuse protection needs the platform's own WAF.
 */
export function getClientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || "local";
}

/**
 * Hashes address + route together.
 *
 * Salted with RATE_LIMIT_SALT where available: an unsalted SHA-256 of an
 * IP is trivially reversible by brute force (there are only ~4bn IPv4
 * addresses), so the salt is what actually keeps the stored key from
 * being an address in disguise.
 */
function buildKey(clientKey: string, bucket: string): string {
  const salt = process.env.RATE_LIMIT_SALT ?? "";
  return createHash("sha256").update(`${salt}|${bucket}|${clientKey}`).digest("hex");
}

/**
 * Consumes one unit against `bucket` for this caller, throwing
 * RateLimitError when the window is exhausted.
 *
 * The count is incremented in ONE statement. A read-then-write would let
 * two concurrent requests both see count = max - 1 and both proceed; the
 * CASE expression below decides "expired window, start at 1" versus
 * "same window, add 1" inside the same atomic UPDATE, so concurrent
 * callers serialize on the row.
 */
export async function consumeRateLimit(
  request: Request,
  bucket: keyof typeof RATE_LIMITS,
): Promise<void> {
  const rule = RATE_LIMITS[bucket];
  const key = buildKey(getClientKey(request), bucket);
  const now = new Date();
  const cutoff = new Date(now.getTime() - rule.windowSeconds * 1000);

  const rows = await prisma.$queryRaw<{ count: number; windowStart: Date }[]>`
    INSERT INTO "RateLimit" ("key", "windowStart", "count")
    VALUES (${key}, ${now}, 1)
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE
        WHEN "RateLimit"."windowStart" < ${cutoff} THEN 1
        ELSE "RateLimit"."count" + 1
      END,
      "windowStart" = CASE
        WHEN "RateLimit"."windowStart" < ${cutoff} THEN ${now}
        ELSE "RateLimit"."windowStart"
      END
    RETURNING "count", "windowStart"
  `;

  const row = rows[0];
  if (!row) return; // Should not happen; never block a customer on our bug.

  if (row.count > rule.max) {
    const windowEnds = new Date(
      new Date(row.windowStart).getTime() + rule.windowSeconds * 1000,
    );
    const retryAfter = Math.max(
      1,
      Math.ceil((windowEnds.getTime() - now.getTime()) / 1000),
    );
    throw new RateLimitError(retryAfter);
  }

  // Sweep stale windows occasionally rather than on every request: rows
  // for callers who never return would otherwise accumulate forever.
  if (Math.random() < 0.01) {
    await prisma.rateLimit
      .deleteMany({ where: { windowStart: { lt: new Date(now.getTime() - 86_400_000) } } })
      .catch(() => {
        // A failed sweep must never fail a customer's request.
      });
  }
}
