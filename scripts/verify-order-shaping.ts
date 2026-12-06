import "dotenv/config";
import { orderService } from "@/services/order.service";
import { orderNumberParamSchema } from "@/validations/order.validation";
import { prisma } from "@/lib/prisma";
import { deleteOrdersDeep } from "./_cleanup-helpers";

/**
 * Checks the order RESPONSE SHAPE: that public tracking leaks no customer
 * PII, that every Decimal becomes a JSON number, and that duplicate product
 * lines are merged before pricing.
 *
 * Separate from verify-order-service.ts, which covers the time-slot
 * capacity / overbooking guarantee.
 *
 * It creates one real order (merging can only be checked by placing one) and
 * deletes it again at the end, the same way verify-order-service.ts cleans up
 * after itself. Production orders are never deleted; this is a throwaway row.
 */

const PII_FIELDS = ["customerName", "customerPhone", "deliveryAddress"] as const;

function assert(label: string, condition: boolean, detail = "") {
  console.log(`  ${condition ? "PASS" : "FAIL"}  ${label}${detail ? ` -> ${detail}` : ""}`);
  if (!condition) process.exitCode = 1;
}

async function main() {
  console.log("=== verify-order-service ===\n");

  // Its own throwaway slot, not the first available one it can find.
  // Borrowing an ambient slot made this script fail for reasons that had
  // nothing to do with it: another script left a full slot behind and this
  // one picked it up and reported "fully booked". A test should not depend
  // on what happens to be in the database.
  const slotStart = new Date(Date.now() + 300 * 86_400_000);
  slotStart.setUTCMinutes(0, 0, 0);
  const slot = await prisma.timeSlot.create({
    data: {
      startTime: slotStart,
      endTime: new Date(slotStart.getTime() + 3_600_000),
      maxOrders: 5,
    },
  });

  const products = await prisma.product.findMany({
    where: { isArchived: false, isAvailable: true },
    take: 2,
    orderBy: { name: "asc" },
  });
  if (products.length < 2) throw new Error("Need 2 available products to test merging");

  const [p1, p2] = products;
  console.log(`slot=${slot.startTime.toISOString()}  p1=${p1.name} (${p1.price})  p2=${p2.name} (${p2.price})\n`);

  console.log("--- duplicate product lines are merged before pricing ---");
  const created = await orderService.createOrder({
    customerName: "Duplicate Line Tester",
    customerPhone: "09170000000",
    orderType: "PICKUP",
    timeSlotId: slot.id,
    paymentMethod: "COD",
    // p1 sent TWICE (2 then 3) plus p2 once.
    items: [
      { productId: p1.id, quantity: 2 },
      { productId: p1.id, quantity: 3 },
      { productId: p2.id, quantity: 1 },
    ],
  });

  console.log(`        created ${created.orderNumber}`);
  assert("3 input lines collapse to 2 items", created.items.length === 2, `got ${created.items.length}`);

  const p1Line = created.items.find((i) => i.productId === p1.id);
  assert("duplicated product has summed quantity 2+3=5", p1Line?.quantity === 5, `got ${p1Line?.quantity}`);

  const expectedTotal =
    Number(p1.price) * 5 + Number(p2.price) * 1;
  assert("totalAmount priced off the merged quantity", created.totalAmount === expectedTotal, `got ${created.totalAmount}, expected ${expectedTotal}`);

  console.log("\n--- money is a JSON number, never a Decimal object ---");
  assert("create: totalAmount is number", typeof created.totalAmount === "number", typeof created.totalAmount);
  assert("create: item price is number", created.items.every((i) => typeof i.price === "number"));

  const byId = await orderService.getOrderById(
    (await prisma.order.findFirstOrThrow({ where: { orderNumber: created.orderNumber } })).id,
  );
  assert("getOrderById: totalAmount is number", typeof byId.totalAmount === "number", typeof byId.totalAmount);
  assert("getOrderById: item prices are numbers", byId.items.every((i) => typeof i.price === "number"));

  const list = await orderService.getAllOrders({ limit: 50 });
  assert("getAllOrders: every totalAmount is number", list.data.every((o) => typeof o.totalAmount === "number"));
  assert("getAllOrders: every item price is number", list.data.every((o) => o.items.every((i) => typeof i.price === "number")));
  const withPayment = list.data.filter((o) => o.payment);
  assert(
    `getAllOrders: payment amounts are numbers (${withPayment.length} with payment)`,
    withPayment.every((o) => typeof o.payment!.amount === "number"),
  );
  assert(
    "no Decimal object survives JSON.stringify",
    !JSON.stringify(list.data).includes('"d":['),
  );

  console.log("\n--- public tracking shape leaks no PII ---");
  const pub = await orderService.getPublicOrderByOrderNumber(created.orderNumber);
  const keys = Object.keys(pub);
  console.log(`        keys: ${keys.join(", ")}`);
  for (const field of PII_FIELDS) {
    assert(`public shape omits ${field}`, !(field in pub));
  }
  assert("public shape has no nested PII either", !PII_FIELDS.some((f) => JSON.stringify(pub).includes(f)));
  assert("public shape still shows status", typeof pub.status === "string");
  assert("public shape still shows totalAmount as number", typeof pub.totalAmount === "number");
  assert("public shape names each item", pub.items.every((i) => typeof i.name === "string" && i.name.length > 0));
  assert("public shape shows the time slot window", !!pub.timeSlot?.startTime);

  console.log("\n--- the admin lookup still returns PII (and must stay behind auth) ---");
  const full = await orderService.getOrderByOrderNumber(created.orderNumber);
  assert("admin shape includes customerPhone", "customerPhone" in full);

  console.log("\n--- order number format validation ---");
  for (const candidate of ["MFE-000001", "mfe-000001", "MFE-1", "MFE-ABCDEF", "'; DROP TABLE", ""]) {
    const result = orderNumberParamSchema.safeParse({ orderNumber: candidate });
    console.log(`  ${result.success ? "ACCEPT" : "REJECT"}  ${JSON.stringify(candidate)}${result.success ? ` -> ${result.data.orderNumber}` : ""}`);
  }

  console.log("\n--- unknown order number ---");
  await orderService
    .getPublicOrderByOrderNumber("MFE-999999")
    .then(() => assert("unknown order throws NotFound", false, "did not throw"))
    .catch((e) => assert("unknown order throws NotFound", e?.code === "NOT_FOUND", e?.code));

  console.log("\n--- cleanup ---");
  const testOrder = await prisma.order.findUnique({
    where: { orderNumber: created.orderNumber },
    select: { id: true },
  });
  if (testOrder) {
    await deleteOrdersDeep([testOrder.id]);
    console.log(`        deleted test order ${created.orderNumber}`);
  }
  await prisma.timeSlot.deleteMany({ where: { id: slot.id } });
  console.log("        deleted the throwaway time slot");

  console.log("\n=== done ===");
}

main()
  .catch((error) => {
    console.error("verify-order-shaping failed:", error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
