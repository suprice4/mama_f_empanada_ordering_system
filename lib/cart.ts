/**
 * The cart's arithmetic, as pure functions over a plain array.
 *
 * None of this touches React, Zustand or localStorage, for two reasons.
 * It is the part with rules in it — merging duplicate lines, dropping a
 * line when its quantity reaches zero, rounding a sum of money — and
 * rules deserve a test that runs in Node in a few milliseconds rather
 * than a browser. And it keeps `cart.store.ts` down to wiring, so the
 * store has nothing in it worth testing.
 *
 * Every function returns a new array. Zustand compares by reference to
 * decide what re-renders, so mutating a line in place would change the
 * data and leave the screen showing the old numbers.
 */
import { round2 } from "./money";

/**
 * A line in the cart.
 *
 * `name` and `price` are copies taken from the menu at the moment of
 * adding, kept only so the cart can draw itself without another request.
 * They are display data and nothing more: checkout sends `productId` and
 * `quantity`, and the server re-reads the real price from the database.
 * So a price change while someone shops cannot be exploited — the worst
 * case is a stale number on screen until the cart is reopened.
 */
export type CartLine = {
  productId: string;
  slug: string;
  name: string;
  price: number;
  quantity: number;
};

/** What `addLine` needs to know about a product. A menu card has all of it. */
export type CartAddition = Omit<CartLine, "quantity">;

/**
 * Adds a product, or increases the quantity if it is already in the cart.
 *
 * Merging matters for more than tidiness: `createOrder` already merges
 * duplicate productIds server-side, so a cart that kept two separate
 * lines for one product would show a total that the confirmed order
 * then disagreed with.
 *
 * The merged line keeps its original position, so adding something you
 * already have does not make the cart jump around.
 */
export function addLine(
  lines: readonly CartLine[],
  product: CartAddition,
  quantity = 1,
): CartLine[] {
  if (!Number.isInteger(quantity) || quantity < 1) return [...lines];

  const existing = lines.find((line) => line.productId === product.productId);
  if (!existing) {
    return [...lines, { ...product, quantity }];
  }

  return lines.map((line) =>
    line.productId === product.productId
      ? // Refresh name and price from the menu we were just handed, so a
        // long-lived localStorage cart does not keep showing last week's
        // price next to a quantity the customer just changed.
        { ...product, quantity: line.quantity + quantity }
      : line,
  );
}

/** Removes a product outright. Removing something absent is not an error. */
export function removeLine(
  lines: readonly CartLine[],
  productId: string,
): CartLine[] {
  return lines.filter((line) => line.productId !== productId);
}

/**
 * Sets an exact quantity, as a quantity input does.
 *
 * Zero or less removes the line rather than storing it, because the order
 * API only accepts positive integers — an invisible `quantity: 0` line
 * would pass through the cart and be rejected at checkout.
 */
export function setQuantity(
  lines: readonly CartLine[],
  productId: string,
  quantity: number,
): CartLine[] {
  if (!Number.isFinite(quantity)) return [...lines];
  const next = Math.trunc(quantity);
  if (next < 1) return removeLine(lines, productId);

  return lines.map((line) =>
    line.productId === productId ? { ...line, quantity: next } : line,
  );
}

/** Total number of boxes, for the badge on the navbar. */
export function cartCount(lines: readonly CartLine[]): number {
  return lines.reduce((sum, line) => sum + line.quantity, 0);
}

/**
 * The displayed total.
 *
 * `round2` is here because this is a multi-item sum, which is exactly the
 * case the money rules reserve it for. It is never sent anywhere: the
 * server recomputes every total from its own prices at checkout, and this
 * number existing in the browser must not tempt anyone into trusting it.
 */
export function cartTotal(lines: readonly CartLine[]): number {
  return round2(lines.reduce((sum, line) => sum + line.price * line.quantity, 0));
}

/** The cart in the shape `POST /api/orders` validates. */
export function toOrderItems(
  lines: readonly CartLine[],
): { productId: string; quantity: number }[] {
  return lines.map(({ productId, quantity }) => ({ productId, quantity }));
}
