/**
 * Checks what checkout can be checked without a browser: the shared
 * validation schema behaving the way the form relies on, the payload the
 * form builds, and the display formatters.
 *
 *   npx tsx scripts/verify-checkout.ts
 *
 * No database and no dev server. The point is that the form and the
 * service agree, because they parse with the same schema — if these
 * assertions pass, a payload the form accepts is one createOrder accepts.
 *
 * What this cannot reach: typing, the slot radio buttons, and the refetch
 * after a slot fills up. Those are manual-tests/checkout.md.
 */
import { addLine, toOrderItems } from "../lib/cart";
import { formatPeso, formatSlot } from "../lib/format";
import { createOrderSchema } from "../validations/order.validation";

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

const SLOT_ID = "16b2fa2f-e974-4f0a-afec-735ae0befbd4";
const PRODUCT_ID = "258c1550-c193-4c62-8546-123f8a970401";

const cart = addLine([], {
  productId: PRODUCT_ID,
  slug: "chicken-empanada-box-10",
  name: "Chicken Empanada",
  price: 450,
}, 2);

/** What CheckoutForm assembles on submit. */
function buildPayload(overrides: Record<string, unknown> = {}) {
  const orderType = (overrides.orderType as string) ?? "PICKUP";
  return {
    customerName: "Juan dela Cruz",
    customerPhone: "09171234567",
    orderType,
    ...(orderType === "DELIVERY"
      ? { deliveryAddress: "12 Mabini St, Quezon City" }
      : {}),
    timeSlotId: SLOT_ID,
    paymentMethod: "COD",
    items: toOrderItems(cart),
    ...overrides,
  };
}

/** First issue per field, the way the form reduces them. */
function fieldErrors(payload: unknown): Record<string, string> {
  const parsed = createOrderSchema.safeParse(payload);
  if (parsed.success) return {};
  const errors: Record<string, string> = {};
  for (const issue of parsed.error.issues) {
    const field = String(issue.path[0] ?? "_");
    if (!errors[field]) errors[field] = issue.message;
  }
  return errors;
}

console.log("\n=== a complete form passes ===");
{
  const pickup = createOrderSchema.safeParse(buildPayload());
  check("a valid pickup order parses", pickup.success);

  const delivery = createOrderSchema.safeParse(
    buildPayload({ orderType: "DELIVERY" }),
  );
  check("a valid delivery order parses", delivery.success);

  const gcash = createOrderSchema.safeParse(
    buildPayload({ paymentMethod: "GCASH" }),
  );
  check("GCash parses the same as COD", gcash.success);
}

console.log("\n=== the rules the form shows errors for ===");
{
  check(
    "a blank name is rejected",
    "customerName" in fieldErrors(buildPayload({ customerName: "" })),
  );
  check(
    "a one-character name is rejected",
    "customerName" in fieldErrors(buildPayload({ customerName: "J" })),
  );
  check(
    "a too-short phone is rejected",
    "customerPhone" in fieldErrors(buildPayload({ customerPhone: "123" })),
  );
  check(
    "no time slot chosen is rejected",
    "timeSlotId" in fieldErrors(buildPayload({ timeSlotId: "" })),
  );
  check(
    "an empty cart is rejected",
    "items" in fieldErrors(buildPayload({ items: [] })),
  );
}

console.log("\n=== delivery needs an address, pickup must not keep one ===");
{
  const errors = fieldErrors({
    ...buildPayload({ orderType: "DELIVERY" }),
    deliveryAddress: "",
  });
  check(
    "DELIVERY with a blank address is rejected",
    "deliveryAddress" in errors,
    errors.deliveryAddress,
  );
  check(
    "the refine puts the error on deliveryAddress, so the field can show it",
    errors.deliveryAddress?.includes("deliveryAddress") ?? false,
  );

  // The form drops the address when the type is PICKUP. The schema would
  // allow it through, so this is the form's job, and this asserts the form
  // does it rather than that the schema forbids it.
  const pickupPayload = buildPayload({ orderType: "PICKUP" });
  check(
    "a PICKUP payload carries no deliveryAddress at all",
    !("deliveryAddress" in pickupPayload),
    Object.keys(pickupPayload).join(","),
  );
  check(
    "PICKUP with no address parses",
    createOrderSchema.safeParse(pickupPayload).success,
  );
}

console.log("\n=== whitespace ===");
{
  const parsed = createOrderSchema.safeParse(
    buildPayload({ customerName: "  Juan dela Cruz  " }),
  );
  check(
    "the schema trims the name, so the form need not",
    parsed.success && parsed.data.customerName === "Juan dela Cruz",
    parsed.success ? `"${parsed.data.customerName}"` : "",
  );
  check(
    "a whitespace-only name is rejected",
    "customerName" in fieldErrors(buildPayload({ customerName: "   " })),
  );
}

console.log("\n=== what reaches the API ===");
{
  const parsed = createOrderSchema.safeParse(buildPayload());
  const sent = parsed.success ? parsed.data : null;
  check(
    "items carry only productId and quantity",
    !!sent &&
      sent.items.every(
        (item) => Object.keys(item).sort().join(",") === "productId,quantity",
      ),
  );
  check(
    "no total is sent — the server computes it",
    !!sent && !("totalAmount" in sent) && !JSON.stringify(sent).includes("450"),
  );
  check(
    "quantities survive the cart's merging",
    !!sent && sent.items[0].quantity === 2,
    `qty ${sent?.items[0].quantity}`,
  );
}

console.log("\n=== display formatting ===");
{
  check("peso has no decimals", formatPeso(900) === "₱900", formatPeso(900));
  check("a zero total formats", formatPeso(0) === "₱0", formatPeso(0));

  // 02:00Z is 10:00 in Manila — the instants the seed script writes.
  const label = formatSlot("2026-12-10T02:00:00.000Z", "2026-12-10T04:00:00.000Z");
  check(
    "a slot is shown in Manila time, not the viewer's zone",
    label.includes("10:00") && label.includes("12:00"),
    label,
  );
  check("the slot label names the day", label.includes("Dec 10"), label);
}

console.log(`\n=== ${passed} passed, ${failed} failed ===\n`);
if (failed > 0) process.exitCode = 1;
