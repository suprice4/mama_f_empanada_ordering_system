import "dotenv/config";
import { orderService } from "@/services/order.service";
import { paymentService } from "@/services/payment.service";
import { prisma } from "@/lib/prisma";
import { AppError } from "@/lib/errors";

/**
 * Walks the whole GCash payment lifecycle, including a rejection and a
 * resubmission, then the status transitions through to COMPLETED.
 *
 * Creates two throwaway orders (one GCASH, one COD) on a throwaway time
 * slot and deletes everything at the end, the way
 * verify-order-service.ts does.
 */

let failures = 0;
function check(label: string, condition: boolean, detail = "") {
  if (!condition) failures++;
  console.log(`  ${condition ? "PASS" : "FAIL"}  ${label}${detail ? ` -> ${detail}` : ""}`);
}

async function expectError(label: string, fn: () => Promise<unknown>, wantCode: string) {
  try {
    await fn();
    check(label, false, "did not throw");
  } catch (error) {
    const code = error instanceof AppError ? error.code : (error as { name?: string })?.name;
    const msg = error instanceof Error ? error.message : String(error);
    check(label, code === wantCode, `${code}: ${msg}`);
  }
}

async function statusOf(orderNumber: string) {
  const o = await prisma.order.findUniqueOrThrow({
    where: { orderNumber },
    include: { payment: true },
  });
  return {
    status: o.status,
    paymentStatus: o.paymentStatus,
    ref: o.payment?.referenceNumber ?? null,
    payStatus: o.payment?.status ?? null,
    reason: o.payment?.rejectionReason ?? null,
  };
}

async function main() {
  console.log("=== verify-payment-flow ===\n");

  const slot = await prisma.timeSlot.create({
    data: {
      startTime: new Date(Date.now() + 30 * 864e5),
      endTime: new Date(Date.now() + 30 * 864e5 + 36e5),
      maxOrders: 10,
    },
  });
  const product = await prisma.product.findFirstOrThrow({
    where: { isAvailable: true, isArchived: false },
  });

  const base = {
    customerName: "Payment Flow Tester",
    customerPhone: "09170000001",
    timeSlotId: slot.id,
    items: [{ productId: product.id, quantity: 1 }],
  };

  console.log("--- a Payment row is created with the order ---");
  const gcash = await orderService.createOrder({ ...base, orderType: "PICKUP", paymentMethod: "GCASH" });
  const cod = await orderService.createOrder({ ...base, orderType: "DELIVERY", deliveryAddress: "123 Test St", paymentMethod: "COD" });
  const gcashId = (await prisma.order.findUniqueOrThrow({ where: { orderNumber: gcash.orderNumber } })).id;
  const codId = (await prisma.order.findUniqueOrThrow({ where: { orderNumber: cod.orderNumber } })).id;

  const gPay = await prisma.payment.findUnique({ where: { orderId: gcashId } });
  const cPay = await prisma.payment.findUnique({ where: { orderId: codId } });
  check("GCASH order has a payment row", !!gPay, `method=${gPay?.method} status=${gPay?.status}`);
  check("COD order has a payment row too", !!cPay, `method=${cPay?.method} status=${cPay?.status}`);
  check("payment amount matches order total", Number(gPay?.amount) === gcash.totalAmount, `${gPay?.amount} vs ${gcash.totalAmount}`);
  check("reference starts null", gPay?.referenceNumber === null);

  console.log("\n--- COD cannot use the GCash flow ---");
  await expectError("COD submitReference rejected", () => paymentService.submitReference(codId, { referenceNumber: "1234567890" }), "VALIDATION_ERROR");
  await expectError("COD verify rejected", () => paymentService.verify(codId), "VALIDATION_ERROR");

  console.log("\n--- GCash cannot be verified before a reference exists ---");
  await expectError("verify with no reference", () => paymentService.verify(gcashId), "VALIDATION_ERROR");
  await expectError("reject with no reference", () => paymentService.reject(gcashId), "VALIDATION_ERROR");

  console.log("\n--- GCash cannot skip verification via the status route ---");
  await expectError("PENDING -> CONFIRMED blocked for GCASH", () => orderService.updateOrderStatus(gcashId, { status: "CONFIRMED" }), "VALIDATION_ERROR");

  console.log("\n--- customer submits a reference (the typo) ---");
  await paymentService.submitReference(gcashId, { referenceNumber: "1111111111111", proofImageUrl: "https://example.com/proof1.png" });
  let s = await statusOf(gcash.orderNumber);
  check("order -> AWAITING_PAYMENT_VERIFICATION", s.status === "AWAITING_PAYMENT_VERIFICATION", s.status);
  check("payment reference stored", s.ref === "1111111111111", String(s.ref));
  check("payment status PENDING", s.payStatus === "PENDING", String(s.payStatus));

  console.log("\n--- a second customer cannot claim the same reference ---");
  const other = await orderService.createOrder({ ...base, orderType: "PICKUP", paymentMethod: "GCASH" });
  const otherId = (await prisma.order.findUniqueOrThrow({ where: { orderNumber: other.orderNumber } })).id;
  await expectError("duplicate reference rejected", () => paymentService.submitReference(otherId, { referenceNumber: "1111111111111" }), "CONFLICT");

  console.log("\n--- customer cannot swap the number out mid-review ---");
  await expectError("resubmit while AWAITING blocked", () => paymentService.submitReference(gcashId, { referenceNumber: "2222222222222" }), "VALIDATION_ERROR");

  console.log("\n--- owner rejects it (typo) -> back to PENDING ---");
  await paymentService.reject(gcashId, { rejectionReason: "reference not found in GCash" });
  s = await statusOf(gcash.orderNumber);
  check("order back to PENDING", s.status === "PENDING", s.status);
  check("payment status REJECTED", s.payStatus === "REJECTED", String(s.payStatus));
  check("rejection reason recorded", s.reason === "reference not found in GCash", String(s.reason));
  check("reference cleared, so it is freed again", s.ref === null, String(s.ref));

  console.log("\n--- the freed reference is now claimable by its rightful order ---");
  await paymentService.submitReference(otherId, { referenceNumber: "1111111111111" });
  check("other order claimed the freed reference", (await statusOf(other.orderNumber)).ref === "1111111111111");

  console.log("\n--- customer resubmits a corrected reference ---");
  await paymentService.submitReference(gcashId, { referenceNumber: "3333333333333" });
  s = await statusOf(gcash.orderNumber);
  check("order -> AWAITING again", s.status === "AWAITING_PAYMENT_VERIFICATION", s.status);
  check("new reference stored", s.ref === "3333333333333", String(s.ref));
  check("stale rejection reason cleared", s.reason === null, String(s.reason));

  console.log("\n--- owner verifies -> CONFIRMED ---");
  await paymentService.verify(gcashId);
  s = await statusOf(gcash.orderNumber);
  check("order -> CONFIRMED", s.status === "CONFIRMED", s.status);
  check("payment VERIFIED", s.payStatus === "VERIFIED", String(s.payStatus));
  await expectError("verifying twice rejected", () => paymentService.verify(gcashId), "CONFLICT");

  console.log("\n--- audit trail survived all of it ---");
  const history = await paymentService.getAttemptHistory(gcashId);
  console.log("        attempts:", history.attempts.map(a => `${a.referenceNumber}:${a.status}${a.rejectionReason ? `(${a.rejectionReason})` : ""}`).join("  "));
  // Two, not three: the typo and the correction. The duplicate-reference
  // submission and the mid-review swap were both refused before any
  // attempt row was written, which is the point.
  check("2 attempts recorded (refused submissions write nothing)", history.attempts.length === 2, String(history.attempts.length));
  check("the rejected typo is still in history", history.attempts.some(a => a.referenceNumber === "1111111111111" && a.status === "REJECTED"));
  check("the verified reference is in history", history.attempts.some(a => a.referenceNumber === "3333333333333" && a.status === "VERIFIED"));
  check("reviewed attempts have a reviewedAt", history.attempts.filter(a => a.status !== "PENDING").every(a => !!a.reviewedAt));

  console.log("\n--- status transitions through fulfilment ---");
  await orderService.updateOrderStatus(gcashId, { status: "PREPARING" });
  await expectError("PICKUP cannot go OUT_FOR_DELIVERY", () => orderService.updateOrderStatus(gcashId, { status: "OUT_FOR_DELIVERY" }), "VALIDATION_ERROR");
  await orderService.updateOrderStatus(gcashId, { status: "READY_FOR_PICKUP" });
  await orderService.updateOrderStatus(gcashId, { status: "COMPLETED" });
  check("order COMPLETED", (await statusOf(gcash.orderNumber)).status === "COMPLETED");
  await expectError("COMPLETED is final", () => orderService.updateOrderStatus(gcashId, { status: "PREPARING" }), "VALIDATION_ERROR");

  console.log("\n--- COD path and allowed-next-statuses helper ---");
  const codNext = await orderService.getAllowedNextStatuses(codId);
  console.log("        COD/DELIVERY PENDING ->", codNext.allowedNextStatuses.join(", "));
  check("COD can be confirmed directly", codNext.allowedNextStatuses.includes("CONFIRMED"));
  check("COD is not offered payment verification", !codNext.allowedNextStatuses.includes("AWAITING_PAYMENT_VERIFICATION"));
  await orderService.updateOrderStatus(codId, { status: "CONFIRMED" });
  await orderService.updateOrderStatus(codId, { status: "PREPARING" });
  const codNext2 = await orderService.getAllowedNextStatuses(codId);
  console.log("        COD/DELIVERY PREPARING ->", codNext2.allowedNextStatuses.join(", "));
  check("DELIVERY offered OUT_FOR_DELIVERY only", codNext2.allowedNextStatuses.includes("OUT_FOR_DELIVERY") && !codNext2.allowedNextStatuses.includes("READY_FOR_PICKUP"));

  console.log("\n--- cancellation from a non-final status ---");
  await orderService.updateOrderStatus(otherId, { status: "CANCELLED" });
  check("order CANCELLED", (await statusOf(other.orderNumber)).status === "CANCELLED");
  await expectError("CANCELLED is final", () => orderService.updateOrderStatus(otherId, { status: "PENDING" }), "VALIDATION_ERROR");

  console.log("\n--- cleanup ---");
  const ids = [gcashId, codId, otherId];
  const payments = await prisma.payment.findMany({ where: { orderId: { in: ids } }, select: { id: true } });
  await prisma.paymentAttempt.deleteMany({ where: { paymentId: { in: payments.map(p => p.id) } } });
  await prisma.payment.deleteMany({ where: { orderId: { in: ids } } });
  await prisma.orderItem.deleteMany({ where: { orderId: { in: ids } } });
  await prisma.order.deleteMany({ where: { id: { in: ids } } });
  await prisma.timeSlot.delete({ where: { id: slot.id } });
  console.log("        removed 3 test orders, their payments/attempts, and the test slot");

  console.log(`\n=== ${failures === 0 ? "all checks passed" : `${failures} FAILURES`} ===`);
  process.exitCode = failures === 0 ? 0 : 1;
}

main()
  .catch((error) => {
    console.error("verify-payment-flow failed:", error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
