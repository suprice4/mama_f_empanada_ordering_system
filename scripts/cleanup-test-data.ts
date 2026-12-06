/**
 * Removes specific rows left behind by manual testing.
 *
 * This is a **hard delete**, which deliberately breaks the app's own rule
 * that orders are never deleted. That rule protects real customer history;
 * these are rows I created myself with curl. So the targets are an explicit
 * allowlist, never a query — a `where` clause that drifts one day deletes a
 * real order.
 *
 * Prints a plan and changes nothing unless you pass --apply:
 *
 *   npx tsx scripts/cleanup-test-data.ts
 *   npx tsx scripts/cleanup-test-data.ts --apply
 */
import "dotenv/config";

import { prisma } from "../lib/prisma";

/** Order numbers to remove, with their items, payment and attempts. */
const ORDER_NUMBERS = ["MFE-000020", "MFE-000024", "MFE-000025"];

/**
 * Time slot ids to remove once nothing references them.
 *
 * The empty string is not a typo: Prisma Studio writes "" instead of
 * generating a UUID, so an unusable row ends up in the table. That is why
 * CLAUDE.md says to insert through scripts and use Studio only for viewing.
 */
const TIME_SLOT_IDS = [
  "", // the Prisma Studio row
  "8f3da52a-6266-4c10-ab40-2583068f1fd4", // slots created while testing
  "33ffbb86-9b8b-4e77-b4d8-d314ce3aecad",
];

const apply = process.argv.includes("--apply");

async function main() {
  const orders = await prisma.order.findMany({
    where: { orderNumber: { in: ORDER_NUMBERS } },
    include: {
      _count: { select: { items: true } },
      payment: { include: { _count: { select: { attempts: true } } } },
    },
  });

  console.log("\n=== orders to delete ===");
  const missing = ORDER_NUMBERS.filter(
    (n) => !orders.some((o) => o.orderNumber === n),
  );
  for (const n of missing) console.log(`  (already gone) ${n}`);
  for (const o of orders) {
    console.log(
      `  ${o.orderNumber}  ${o.status}  items=${o._count.items}  ` +
        `payment=${o.payment ? `1 (attempts=${o.payment._count.attempts})` : "0"}`,
    );
  }

  const slots = await prisma.timeSlot.findMany({
    where: { id: { in: TIME_SLOT_IDS } },
    include: { _count: { select: { orders: true } } },
  });

  console.log("\n=== time slots to delete ===");
  for (const s of slots) {
    const blocked = s._count.orders > 0;
    console.log(
      `  id=${JSON.stringify(s.id)}  ${s.startTime.toISOString()}  ` +
        `orders=${s._count.orders}${blocked ? "  <- BLOCKED, left alone" : ""}`,
    );
  }
  if (slots.length === 0) console.log("  (none found)");

  if (!apply) {
    console.log("\nDry run. Nothing was changed. Re-run with --apply.\n");
    await prisma.$disconnect();
    return;
  }

  // One transaction: either the whole cleanup lands or none of it does, so a
  // failure halfway cannot leave an order without its items.
  const result = await prisma.$transaction(async (tx) => {
    let items = 0;
    let attempts = 0;
    let payments = 0;

    for (const o of orders) {
      // Children first. These relations are required, so Prisma's default
      // referential action is Restrict: deleting the order first would fail.
      items += (await tx.orderItem.deleteMany({ where: { orderId: o.id } })).count;
      if (o.payment) {
        attempts += (
          await tx.paymentAttempt.deleteMany({ where: { paymentId: o.payment.id } })
        ).count;
        payments += (await tx.payment.deleteMany({ where: { id: o.payment.id } })).count;
      }
    }

    const deletedOrders = await tx.order.deleteMany({
      where: { id: { in: orders.map((o) => o.id) } },
    });

    // Only slots that nothing references. A slot with orders must survive:
    // the surviving orders still point at it.
    const freeSlotIds = slots.filter((s) => s._count.orders === 0).map((s) => s.id);
    const deletedSlots = await tx.timeSlot.deleteMany({
      where: { id: { in: freeSlotIds } },
    });

    return { items, attempts, payments, orders: deletedOrders.count, slots: deletedSlots.count };
  });

  console.log("\n=== deleted ===");
  console.log(`  order items:      ${result.items}`);
  console.log(`  payment attempts: ${result.attempts}`);
  console.log(`  payments:         ${result.payments}`);
  console.log(`  orders:           ${result.orders}`);
  console.log(`  time slots:       ${result.slots}`);

  // The order counter is never rewound: order numbers must stay unique for
  // good, so the next real order carries on from where these left off.
  const counter = await prisma.orderCounter.findFirst();
  console.log(`\n  order counter left at ${counter?.lastNumber ?? "(none)"} — numbers are never reused.\n`);

  await prisma.$disconnect();
}

main().catch(async (error) => {
  console.error(error);
  await prisma.$disconnect();
  process.exit(1);
});
