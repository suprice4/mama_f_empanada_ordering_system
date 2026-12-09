/**
 * Checks lib/cart.ts, the cart's arithmetic.
 *
 *   npx tsx scripts/verify-cart.ts
 *
 * Touches no database and no browser: these are pure functions, so this
 * runs in milliseconds and is safe anywhere. The Zustand store in
 * lib/cart.store.ts is deliberately not tested here — it only forwards to
 * these functions, and testing it would mean faking localStorage to learn
 * nothing.
 */
import {
  addLine,
  cartCount,
  cartTotal,
  removeLine,
  setQuantity,
  toOrderItems,
  type CartLine,
} from "../lib/cart";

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

const chicken = {
  productId: "258c1550-c193-4c62-8546-123f8a970401",
  slug: "chicken-empanada",
  name: "Chicken Empanada",
  price: 450,
};

const ham = {
  productId: "d24e7f2e-3fab-48f8-b2c5-bd060bdee6b2",
  slug: "ham-cheese",
  name: "Ham & Cheese",
  price: 450,
};

console.log("\n=== adding ===");
{
  const one = addLine([], chicken);
  check("adding to an empty cart makes one line", one.length === 1);
  check("quantity defaults to 1", one[0].quantity === 1);

  const two = addLine(one, ham);
  check("a different product makes a second line", two.length === 2);

  const merged = addLine(two, chicken, 2);
  check(
    "adding the same product merges instead of duplicating",
    merged.length === 2,
    `${merged.length} lines`,
  );
  check(
    "the merged line sums the quantities",
    merged[0].quantity === 3,
    `qty ${merged[0].quantity}`,
  );
  check(
    "the merged line keeps its position",
    merged[0].productId === chicken.productId,
  );

  const stale = addLine(
    [{ ...chicken, price: 400, quantity: 1 }],
    chicken,
    1,
  );
  check(
    "merging refreshes a stale saved price from the menu",
    stale[0].price === 450,
    `P${stale[0].price}`,
  );

  check("a zero quantity adds nothing", addLine([], chicken, 0).length === 0);
  check(
    "a fractional quantity adds nothing",
    addLine([], chicken, 1.5).length === 0,
  );
}

console.log("\n=== it never mutates ===");
{
  const before: CartLine[] = [{ ...chicken, quantity: 1 }];
  const after = addLine(before, chicken, 1);
  check(
    "the input array is left alone",
    before.length === 1 && before[0].quantity === 1,
    `qty still ${before[0].quantity}`,
  );
  check("a new array comes back", before !== after);
}

console.log("\n=== quantity and removal ===");
{
  const cart = addLine(addLine([], chicken, 2), ham, 1);

  check(
    "setQuantity sets an exact value",
    setQuantity(cart, chicken.productId, 5)[0].quantity === 5,
  );
  check(
    "setQuantity to 0 removes the line, never stores 0",
    setQuantity(cart, chicken.productId, 0).length === 1,
  );
  check(
    "a negative quantity removes the line too",
    setQuantity(cart, chicken.productId, -3).length === 1,
  );
  check(
    "a fractional quantity truncates",
    setQuantity(cart, chicken.productId, 2.9)[0].quantity === 2,
  );
  check(
    "NaN leaves the cart untouched",
    setQuantity(cart, chicken.productId, Number.NaN)[0].quantity === 2,
  );
  check("remove drops the line", removeLine(cart, ham.productId).length === 1);
  check(
    "removing something absent is not an error",
    removeLine(cart, "no-such-id").length === 2,
  );
  check(
    "setQuantity on something absent changes nothing",
    setQuantity(cart, "no-such-id", 9).length === 2,
  );
}

console.log("\n=== totals ===");
{
  const cart = addLine(addLine([], chicken, 2), ham, 1);
  check("cartCount sums quantities, not lines", cartCount(cart) === 3, "3");
  check("cartTotal multiplies then sums", cartTotal(cart) === 1350, "P1350");
  check("an empty cart totals 0", cartTotal([]) === 0);
  check("an empty cart counts 0", cartCount([]) === 0);

  // The case round2 exists for: three lines whose float sum drifts.
  const centavos = [
    { ...chicken, price: 0.1, quantity: 1 },
    { ...ham, price: 0.2, quantity: 1 },
  ];
  check(
    "a float sum is rounded to centavos",
    cartTotal(centavos) === 0.3,
    `${cartTotal(centavos)}`,
  );
}

console.log("\n=== what checkout sends ===");
{
  const cart = addLine(addLine([], chicken, 2), ham, 1);
  const items = toOrderItems(cart);
  check(
    "only productId and quantity go to the API",
    items.every((item) => Object.keys(item).sort().join(",") === "productId,quantity"),
    Object.keys(items[0]).join(","),
  );
  check(
    "no price is sent, so the server cannot be told what to charge",
    !JSON.stringify(items).includes("450"),
  );
  check("every quantity is a positive integer", items.every((i) => Number.isInteger(i.quantity) && i.quantity > 0));
}

console.log(`\n=== ${passed} passed, ${failed} failed ===\n`);
if (failed > 0) process.exitCode = 1;
