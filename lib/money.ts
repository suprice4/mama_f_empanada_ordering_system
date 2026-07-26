/**
 * Shared money utilities. Used by Product now, and will be reused by
 * Order later for summing multiple line-item prices.
 */

type Decimalish = { toNumber: () => number };

function isDecimalish(value: unknown): value is Decimalish {
  return (
    typeof value === "object" &&
    value !== null &&
    "toNumber" in value &&
    typeof (value as { toNumber: unknown }).toNumber === "function"
  );
}

/**
 * Safely converts a Prisma Decimal (or a string/number that represents
 * a money value) into a plain JS number.
 *
 * - Prisma Decimal instances expose a `.toNumber()` method — we use
 *   that instead of `Number(decimal)` or string coercion, since it's
 *   the documented, reliable way to pull a JS number out of a Decimal.
 * - Strings (e.g. "55", "450.50") are parsed with Number().
 * - Plain numbers pass through unchanged.
 *
 * Throws on anything it can't safely convert, rather than silently
 * returning NaN — a bad price should fail loudly, not become NaN in a
 * JSON response.
 */
export function toNumber(value: unknown): number {
  if (typeof value === "number") {
    return value;
  }

  if (typeof value === "string") {
    const parsed = Number(value);
    if (Number.isNaN(parsed)) {
      throw new TypeError(
        `toNumber: cannot convert string "${value}" to a number`
      );
    }
    return parsed;
  }

  if (isDecimalish(value)) {
    return value.toNumber();
  }

  throw new TypeError(`toNumber: unsupported value type: ${typeof value}`);
}

/**
 * Rounds a number to 2 decimal places without the classic
 * `Math.round(1.005 * 100) / 100` floating-point trap (that expression
 * evaluates to 1 instead of 1.01, because 1.005 itself can't be
 * represented exactly in binary floating point, so multiplying by 100
 * doesn't land cleanly on 100.5).
 *
 * Approach used: exponential-notation string round-trip —
 * `Number(Math.round(Number(`${value}e2`)) + "e-2")`.
 *
 * Why this one: appending "e2" to the value as a *string* and letting
 * `Number()` parse it shifts the decimal point using decimal string
 * parsing rules, not binary float multiplication — so it sidesteps the
 * specific class of rounding error that `value * 100` introduces. It's
 * a small, dependency-free trick (no decimal.js/big.js needed), which
 * fits this project's deliberately-simple "small peso amounts, few
 * items per order" approach. It isn't bulletproof for arbitrary-
 * precision arithmetic, but it's a real, well-known improvement over
 * naive multiply-round-divide, and it's sufficient at this scale.
 */
export function round2(value: number): number {
  const shifted = Number(`${value}e2`);
  const rounded = Math.round(shifted);
  return Number(`${rounded}e-2`);
}