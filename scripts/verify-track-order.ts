/**
 * Checks the tracking page's data and its status display rules.
 *
 *   npx tsx scripts/verify-track-order.ts
 *
 * Creates its own order, tracks it by number through the real service, and
 * asserts the page can render every status without a gap. Cleans up with
 * deleteSlotDeep.
 *
 * The assertion that matters most is again the negative one: the shape
 * behind this page is served from a route anyone can walk, so it must
 * carry no customer PII at all.
 */
import "dotenv/config";

import { prisma } from "../lib/prisma";
import { OrderStatus } from "../lib/generated/prisma/enums";
import {
  CUSTOMER_STATUS,
  customerTimeline,
  isOffTimeline,
  timelinePosition,
} from "../lib/order-status-display";
import { orderService } from "../services/order.service";
import { orderNumberParamSchema } from "../validations/order.validation";
import { deleteSlotDeep } from "./_cleanup-helpers";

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

const PII_FIELDS = ["customerName", "customerPhone", "deliveryAddress"];
const ALL_STATUSES = Object.keys(OrderStatus) as (keyof typeof OrderStatus)[];

function main_sync() {
  console.log("");
  console.log("=== every status has customer wording ===");
  for (const status of ALL_STATUSES) {
    const copy = CUSTOMER_STATUS[status];
    check(
      `${status} has a label and a detail`,
      !!copy && copy.label.length > 0 && copy.detail.length > 0,
      copy?.label,
    );
  }
  check(
    "no label still reads like the admin wording",
    CUSTOMER_STATUS.AWAITING_PAYMENT_VERIFICATION.label !==
      "Awaiting payment verification",
    CUSTOMER_STATUS.AWAITING_PAYMENT_VERIFICATION.label,
  );

  console.log("");
  console.log("=== the timeline matches the kind of order ===");
  {
    const pickupCod = customerTimeline("PICKUP", "COD");
    check(
      "a COD order shows no payment-verification step",
      !pickupCod.includes("AWAITING_PAYMENT_VERIFICATION"),
      pickupCod.join(" > "),
    );
    check(
      "a pickup order shows no delivery step",
      !pickupCod.includes("OUT_FOR_DELIVERY"),
    );
    check("a pickup order shows the pickup step", pickupCod.includes("READY_FOR_PICKUP"));

    const deliveryGcash = customerTimeline("DELIVERY", "GCASH");
    check(
      "a GCash order shows the payment step",
      deliveryGcash.includes("AWAITING_PAYMENT_VERIFICATION"),
    );
    check(
      "a delivery order shows no pickup step",
      !deliveryGcash.includes("READY_FOR_PICKUP"),
      deliveryGcash.join(" > "),
    );
    check("a delivery order shows the delivery step", deliveryGcash.includes("OUT_FOR_DELIVERY"));

    check("a COD timeline is 5 steps", pickupCod.length === 5, `${pickupCod.length}`);
    check("a GCash timeline is 6", deliveryGcash.length === 6, `${deliveryGcash.length}`);

    // Four combinations, and every step in each must be drawable.
    for (const orderType of ["PICKUP", "DELIVERY"] as const) {
      for (const paymentMethod of ["COD", "GCASH"] as const) {
        const steps = customerTimeline(orderType, paymentMethod);
        check(
          `${orderType}/${paymentMethod}: every step has wording`,
          steps.every((step) => !!CUSTOMER_STATUS[step]),
        );
        check(
          `${orderType}/${paymentMethod}: no step repeats`,
          new Set(steps).size === steps.length,
        );
        check(
          `${orderType}/${paymentMethod}: starts at PENDING, ends COMPLETED`,
          steps[0] === "PENDING" && steps.at(-1) === "COMPLETED",
        );
      }
    }
  }

  console.log("");
  console.log("=== position on the line ===");
  {
    const steps = customerTimeline("PICKUP", "GCASH");
    check("PENDING is first", timelinePosition("PENDING", steps) === 0);
    check(
      "PREPARING sits after CONFIRMED",
      timelinePosition("PREPARING", steps) > timelinePosition("CONFIRMED", steps),
    );
    check("COMPLETED is last", timelinePosition("COMPLETED", steps) === steps.length - 1);
    check(
      "CANCELLED is not on the line at all",
      timelinePosition("CANCELLED", steps) === -1,
    );
    check("and is flagged as off it", isOffTimeline("CANCELLED"));
    check("while a live status is not", !isOffTimeline("PREPARING"));

    // A COD order that somehow reached AWAITING_PAYMENT_VERIFICATION would
    // not be on its own timeline. The page renders -1 as "nothing done
    // yet" rather than crashing, which this records as intended.
    const codSteps = customerTimeline("PICKUP", "COD");
    check(
      "a status outside its own timeline returns -1, not a crash",
      timelinePosition("AWAITING_PAYMENT_VERIFICATION", codSteps) === -1,
    );
  }
}

async function main() {
  main_sync();

  console.log("");
  console.log("=== the order number the form accepts ===");
  check(
    "lowercase is uppercased, so typing mfe-000001 works",
    orderNumberParamSchema.safeParse({ orderNumber: "mfe-000001" }).success,
  );
  check(
    "surrounding spaces are trimmed",
    orderNumberParamSchema.safeParse({ orderNumber: "  MFE-000001  " }).success,
  );
  check(
    "a bare number is refused before a request goes out",
    !orderNumberParamSchema.safeParse({ orderNumber: "72" }).success,
  );
  check(
    "too few digits is refused",
    !orderNumberParamSchema.safeParse({ orderNumber: "MFE-72" }).success,
  );

  const product = await prisma.product.findFirst({
    where: { isArchived: false, isAvailable: true },
    select: { id: true },
  });
  if (!product) throw new Error("No available product — run scripts/seed.ts");

  const start = new Date(Date.now() + 96 * 60 * 60 * 1000);
  const slot = await prisma.timeSlot.create({
    data: {
      startTime: start,
      endTime: new Date(start.getTime() + 60 * 60 * 1000),
      maxOrders: 2,
    },
  });

  try {
    const created = await orderService.createOrder({
      customerName: "Script Track Tester",
      customerPhone: "09170000002",
      orderType: "DELIVERY",
      deliveryAddress: "99 Secret Street, Quezon City",
      timeSlotId: slot.id,
      paymentMethod: "GCASH",
      items: [{ productId: product.id, quantity: 2 }],
    });

    console.log("");
    console.log("=== tracking it by number ===");
    const tracked = await orderService.getPublicOrderByOrderNumber(created.orderNumber);
    check("the order is found by its number", tracked.orderNumber === created.orderNumber);
    check("status is PENDING", tracked.status === "PENDING", tracked.status);
    check("the total is a plain number", typeof tracked.totalAmount === "number");
    check("items carry names", tracked.items.length === 1 && !!tracked.items[0].name);
    check("the time slot is included", tracked.timeSlot !== null);
    check(
      "orderType and paymentMethod are there, so the timeline can be built",
      tracked.orderType === "DELIVERY" && tracked.paymentMethod === "GCASH",
    );

    console.log("");
    console.log("=== it leaks nothing, and this route is enumerable ===");
    const serialized = JSON.stringify(tracked);
    for (const field of PII_FIELDS) {
      check(`${field} is absent`, !(field in tracked));
    }
    check("the name does not appear anywhere", !serialized.includes("Script Track Tester"));
    check("nor the phone", !serialized.includes("09170000002"));
    check("nor the delivery address", !serialized.includes("Secret Street"));

    console.log("");
    console.log("=== an unknown number ===");
    let notFound = false;
    try {
      await orderService.getPublicOrderByOrderNumber("MFE-999999");
    } catch {
      notFound = true;
    }
    check("an unknown order throws, so the page can say so", notFound);

    console.log("");
    console.log("=== the page can draw this order at every stage ===");
    const steps = customerTimeline(tracked.orderType, tracked.paymentMethod);
    for (const step of steps) {
      const index = timelinePosition(step, steps);
      check(
        `${step} places on the line at ${index}`,
        index >= 0 && !!CUSTOMER_STATUS[step].label,
      );
    }
  } finally {
    console.log("");
    console.log("--- cleanup ---");
    await deleteSlotDeep(slot.id);
    console.log("        removed the test order and the throwaway slot");
  }

  console.log("");
  console.log(`=== ${passed} passed, ${failed} failed ===`);
  console.log("");
  if (failed > 0) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
