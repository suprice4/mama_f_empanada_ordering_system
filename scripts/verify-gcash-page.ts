/**
 * Checks the public payment read and the GCash screen's rules.
 *
 *   npx tsx scripts/verify-gcash-page.ts
 *
 * Creates its own GCash order, drives it through submit → reject →
 * resubmit → verify against the real service, and asserts what the
 * customer's screen is allowed to see at each step. Cleans up after
 * itself with scripts/_cleanup-helpers.ts.
 *
 * The assertion that matters most is the negative one: the public shape
 * must never carry customerName, customerPhone or deliveryAddress, since
 * the route serving it is unauthenticated.
 */
import "dotenv/config";

import { prisma } from "../lib/prisma";
import { getGcashDetails } from "../lib/gcash";
import { buildOrderButtons } from "../services/notification.service";
import { orderService } from "../services/order.service";
import { paymentService } from "../services/payment.service";
import { submitPaymentReferenceSchema } from "../validations/order.validation";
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
const REFERENCE = `9${Date.now()}`.slice(0, 13);

async function main() {
  const product = await prisma.product.findFirst({
    where: { isArchived: false, isAvailable: true },
    select: { id: true },
  });
  if (!product) throw new Error("No available product — run scripts/seed.ts");

  // Its own slot, never a borrowed one: two earlier scripts broke by
  // depending on whatever happened to be in the database.
  const start = new Date(Date.now() + 72 * 60 * 60 * 1000);
  const slot = await prisma.timeSlot.create({
    data: {
      startTime: start,
      endTime: new Date(start.getTime() + 60 * 60 * 1000),
      maxOrders: 3,
    },
  });

  try {
    const order = await orderService.createOrder({
      customerName: "Script GCash Tester",
      customerPhone: "09170000000",
      orderType: "PICKUP",
      timeSlotId: slot.id,
      paymentMethod: "GCASH",
      items: [{ productId: product.id, quantity: 1 }],
    });
    console.log("\n=== the public shape leaks nothing ===");
    const fresh = await paymentService.getPublicPaymentState(order.id);
    for (const field of PII_FIELDS) {
      check(`${field} is absent`, !(field in fresh));
    }
    check(
      "nor does the serialized payload contain the name",
      !JSON.stringify(fresh).includes("Script GCash Tester"),
    );
    check(
      "nor the phone number",
      !JSON.stringify(fresh).includes("09170000000"),
    );

    console.log("\n=== what the screen needs IS there ===");
    check("orderNumber", fresh.orderNumber === order.orderNumber);
    check("status", fresh.status === "PENDING", fresh.status);
    check("paymentMethod, so a COD order can be turned away", fresh.paymentMethod === "GCASH");
    check("totalAmount is a plain number", typeof fresh.totalAmount === "number");
    check("items carry names for the summary", fresh.items.length === 1 && !!fresh.items[0].name);
    check("the time slot is included", fresh.timeSlot !== null);
    check("referenceNumber is null before paying", fresh.referenceNumber === null);
    check("rejectionReason is null before paying", fresh.rejectionReason === null);

    // The buttons my mother actually sees. This block exists because the
    // GCash flow was broken in practice: the only notification was sent at
    // PENDING, where there are correctly no verify/reject buttons, and
    // nothing notified her when the reference arrived. So the payment sat
    // unverified with no way to act on it.
    console.log("");
    console.log("=== her buttons, before the payment ===");
    const pendingButtons = buildOrderButtons(await orderService.getOrderById(order.id))
      .flat()
      .map((button) => button.callback_data);
    check(
      "PENDING offers no verify/reject, because there is nothing to verify",
      !pendingButtons.some((data) => data.startsWith("pv:") || data.startsWith("pr:")),
      pendingButtons.join(" "),
    );

    console.log("\n=== submitting a reference ===");
    // Parsed exactly as the form does, including the transform.
    const parsed = submitPaymentReferenceSchema.parse({ referenceNumber: ` ${REFERENCE} ` });
    check(
      "the schema trims and uppercases, so the form sends the parsed value",
      parsed.referenceNumber === REFERENCE,
      parsed.referenceNumber,
    );

    // The POST's OWN response, not a re-read. This route is public, and it
    // used to answer with the whole order because toPaymentFlowResponse
    // spreads it wholesale. Asserted here so it cannot drift back.
    const posted = await paymentService.submitReference(order.id, parsed);
    for (const field of PII_FIELDS) {
      check(`the POST response omits ${field}`, !(field in posted));
    }
    check(
      "the POST response carries no name or phone anywhere",
      !JSON.stringify(posted).includes("Script GCash Tester") &&
        !JSON.stringify(posted).includes("09170000000"),
    );
    check(
      "and still returns what the screen needs",
      posted.status === "AWAITING_PAYMENT_VERIFICATION" &&
        posted.referenceNumber === REFERENCE,
    );

    const submitted = await paymentService.getPublicPaymentState(order.id);
    check(
      "the order moves to AWAITING_PAYMENT_VERIFICATION",
      submitted.status === "AWAITING_PAYMENT_VERIFICATION",
      submitted.status,
    );
    check(
      "the customer can see the reference they submitted",
      submitted.referenceNumber === REFERENCE,
    );
    check("still no PII", PII_FIELDS.every((f) => !(f in submitted)));

    console.log("");
    console.log("=== her buttons, once the payment is in ===");
    const awaitingButtons = buildOrderButtons(await orderService.getOrderById(order.id))
      .flat()
      .map((button) => button.callback_data);
    check(
      "a verify button now exists",
      awaitingButtons.some((data) => data.startsWith("pv:")),
      awaitingButtons.join(" "),
    );
    check(
      "and two reject buttons, so the reason tells the customer what to fix",
      awaitingButtons.filter((data) => data.startsWith("pr:")).length === 2,
    );
    check(
      "the message text shows the reference rather than 'none submitted'",
      (await orderService.getOrderById(order.id)).payment?.referenceNumber === REFERENCE,
    );

    console.log("\n=== rejection, and the reason reaching the customer ===");
    await paymentService.reject(order.id, {
      rejectionReason: "No payment found with that reference",
    });
    const rejectedState = await paymentService.getPublicPaymentState(order.id);
    check(
      "the order returns to PENDING so it can be fixed, not cancelled",
      rejectedState.status === "PENDING",
      rejectedState.status,
    );
    check("paymentStatus is REJECTED", rejectedState.paymentStatus === "REJECTED");
    check(
      "the reason is visible, which is the whole point",
      rejectedState.rejectionReason === "No payment found with that reference",
      rejectedState.rejectionReason ?? "null",
    );

    console.log("\n=== resubmitting ===");
    const second = `${REFERENCE}X`.slice(0, 13);
    await paymentService.submitReference(order.id, { referenceNumber: second });
    const resubmitted = await paymentService.getPublicPaymentState(order.id);
    check(
      "a resubmission is accepted from PENDING",
      resubmitted.status === "AWAITING_PAYMENT_VERIFICATION",
    );
    check(
      "the stale rejection reason is cleared",
      resubmitted.rejectionReason === null,
      resubmitted.rejectionReason ?? "null",
    );

    console.log("\n=== verification ===");
    // verify() and reject() deliberately KEEP the full order shape: both
    // are behind requireAdmin, and my mother confirming an order should see
    // who it is for. Asserted so the narrowing of submitReference is not
    // later "tidied up" into these as well.
    const adminView = await paymentService.verify(order.id);
    check(
      "verify() still returns the admin shape, PII included",
      "customerName" in adminView && adminView.customerName === "Script GCash Tester",
    );

    const verified = await paymentService.getPublicPaymentState(order.id);
    check("the order is CONFIRMED", verified.status === "CONFIRMED", verified.status);
    check("paymentStatus is VERIFIED", verified.paymentStatus === "VERIFIED");

    console.log("\n=== a COD order is turned away ===");
    const cod = await orderService.createOrder({
      customerName: "Script COD Tester",
      customerPhone: "09170000001",
      orderType: "PICKUP",
      timeSlotId: slot.id,
      paymentMethod: "COD",
      items: [{ productId: product.id, quantity: 1 }],
    });
    const codState = await paymentService.getPublicPaymentState(cod.id);
    check(
      "the page can tell a COD order apart before rendering a form",
      codState.paymentMethod === "COD",
    );
    let refused = false;
    try {
      await paymentService.submitReference(cod.id, { referenceNumber: "1234567890" });
    } catch {
      refused = true;
    }
    check("and the service refuses a reference on it anyway", refused);

    console.log("\n=== an unknown order ===");
    let notFound = false;
    try {
      await paymentService.getPublicPaymentState("00000000-0000-4000-8000-000000000000");
    } catch {
      notFound = true;
    }
    check("an unknown UUID throws, so the page can 404", notFound);

    console.log("\n=== configuration ===");
    const gcash = getGcashDetails();
    check(
      "getGcashDetails reports whether it is configured",
      typeof gcash.configured === "boolean",
      gcash.configured ? "configured" : "NOT configured — the screen says so",
    );

  } finally {
    // deleteSlotDeep removes every order on the slot as well, so one call
    // covers both test orders however far the script got.
    console.log("");
    console.log("--- cleanup ---");
    await deleteSlotDeep(slot.id);
    console.log("        removed the test orders and the throwaway slot");
  }

  console.log(`\n=== ${passed} passed, ${failed} failed ===\n`);
  if (failed > 0) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
