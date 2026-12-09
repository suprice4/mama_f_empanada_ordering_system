import { prisma } from "@/lib/prisma";
import { orderRepository } from "@/repositories/order.repository";
import {
  paymentRepository,
  orderStatusRepository,
} from "@/repositories/payment.repository";
import { assertTransition } from "@/lib/order-status";
import type {
  OrderStatus,
  OrderType,
  PaymentMethod,
  PaymentStatus,
} from "@/lib/generated/prisma/enums";
import { toNumber } from "@/lib/money";
import {
  NotFoundError,
  ValidationError,
  ConflictError,
} from "@/lib/errors";
import {
  submitPaymentReferenceSchema,
  rejectPaymentSchema,
} from "@/validations/order.validation";

/**
 * GCash payment flow. There is no payment gateway: the customer pays via
 * QR, submits the reference number here, and the shop owner verifies or
 * rejects it from Telegram (task 4).
 *
 *   PENDING ──submitReference──> AWAITING_PAYMENT_VERIFICATION
 *                                   │
 *                      verify ──────┼──> CONFIRMED   (payment VERIFIED)
 *                                   │
 *                      reject ──────┴──> PENDING     (payment REJECTED)
 *                                          │
 *                                          └─ customer may resubmit
 *
 * Rejection returns the order to PENDING rather than cancelling it,
 * because the overwhelmingly common cause is a mistyped reference. An
 * order that genuinely must die is cancelled explicitly instead, via
 * orderService.updateOrderStatus.
 */
export const paymentService = {
  /**
   * Loads an order with its payment, or throws. Used by all three flows.
   */
  async getPaymentForOrder(orderId: string) {
    const order = await orderRepository.findById(orderId);
    if (!order) {
      throw new NotFoundError("Order not found");
    }

    const payment = await paymentRepository.findByOrderId(orderId);
    if (!payment) {
      // Orders created since task 3 always have one (same transaction).
      // An order from before that migration will not.
      throw new NotFoundError("This order has no payment record");
    }

    return { order, payment };
  },

  /**
   * The PII-free payment state behind the customer's GCash screen.
   *
   * A separate method rather than reusing getPaymentForOrder, which
   * returns the whole order — name, phone, delivery address — and is only
   * ever called from flows that already required admin or already had the
   * order id from creating it.
   *
   * Built by allow-list, the same discipline as toPublicOrderResponse: a
   * field added to the schema later cannot leak in by accident.
   *
   * Two things here are deliberately NOT in the public tracking shape:
   *
   *   referenceNumber — the number this customer submitted themselves,
   *   so they can see what the shop is looking at.
   *
   *   rejectionReason — without it a rejected customer has nothing to act
   *   on and will resubmit the same wrong number. The schema comment on
   *   Payment.rejectionReason says it is shown to the customer; this is
   *   where that becomes true.
   *
   * Safe to serve unauthenticated because the key is the order's UUID, not
   * its order number. Order numbers are sequential and walkable, which is
   * exactly why the tracking endpoint keys on them and serves less. A v4
   * UUID cannot be guessed, so holding the link is the authorization —
   * the same shape as a password-reset link. It must therefore never be
   * put anywhere public.
   */
  async getPublicPaymentState(orderId: string) {
    const { order, payment } = await this.getPaymentForOrder(orderId);
    return toPublicPaymentState(order, payment);
  },

  /**
   * CUSTOMER action: submit (or resubmit) the GCash reference number.
   *
   * Allowed from PENDING only. A reference already awaiting verification
   * must be verified or rejected first — otherwise a customer could swap
   * the number out from under the owner mid-review.
   *
   * Returns the PII-free shape, not the whole order. This route is public,
   * and it used to answer with customerName, customerPhone and
   * deliveryAddress because toPaymentFlowResponse spreads the order
   * wholesale. Nothing leaked to a third party — the caller already holds
   * the UUID, and it is their own data — but it travelled the wire and sat
   * in the browser for no reason, and the rule everywhere else in this
   * codebase is that a public shape is built by allow-list.
   *
   * verify() and reject() keep the full shape on purpose: both are behind
   * requireAdmin, and my mother looking at an order she is confirming
   * should see who it is for.
   */
  async submitReference(orderId: string, rawInput: unknown) {
    const input = submitPaymentReferenceSchema.parse(rawInput);
    const { order, payment } = await this.getPaymentForOrder(orderId);

    if (order.paymentMethod !== "GCASH") {
      throw new ValidationError(
        "Only GCASH orders take a payment reference; this order is COD",
      );
    }

    // assertTransition also rejects terminal statuses and the
    // already-awaiting case, with the reason spelled out.
    assertTransition({
      from: order.status,
      to: "AWAITING_PAYMENT_VERIFICATION",
      orderType: order.orderType,
      paymentMethod: order.paymentMethod,
    });

    // Friendly pre-check in front of @unique(Payment.referenceNumber).
    // The constraint is still the real guard against a concurrent claim.
    const clash = await paymentRepository.findByReferenceNumber(
      input.referenceNumber,
    );
    if (clash && clash.orderId !== orderId) {
      throw new ConflictError(
        "That payment reference is already being used for another order",
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      // The attempt row is the permanent record of what was submitted;
      // the Payment fields below are only ever the CURRENT claim.
      await paymentRepository.createAttempt(
        {
          paymentId: payment.id,
          referenceNumber: input.referenceNumber,
          proofImageUrl: input.proofImageUrl,
        },
        tx,
      );

      await paymentRepository.update(
        payment.id,
        {
          referenceNumber: input.referenceNumber,
          proofImageUrl: input.proofImageUrl ?? null,
          status: "PENDING",
          // Clear any previous rejection: this is a fresh claim, and a
          // stale reason shown next to a pending reference is confusing.
          rejectionReason: null,
        },
        tx,
      );

      return orderStatusRepository.updateStatus(
        orderId,
        { status: "AWAITING_PAYMENT_VERIFICATION", paymentStatus: "PENDING" },
        tx,
      );
    });

    // updateStatus includes the payment it just wrote, so this needs no
    // second read.
    return toPublicPaymentState(updated, updated.payment);
  },

  /**
   * ADMIN action: the owner found the payment in her GCash and accepts it.
   * ADMIN ONLY at the route (see lib/auth.ts); the service itself stays
   * callable from scripts and from task 4's Telegram handler.
   */
  async verify(orderId: string) {
    const { order, payment } = await this.getPaymentForOrder(orderId);

    if (order.paymentMethod !== "GCASH") {
      throw new ValidationError("Only GCASH payments need verification");
    }
    if (!payment.referenceNumber) {
      throw new ValidationError(
        "No payment reference has been submitted for this order yet",
      );
    }
    if (payment.status === "VERIFIED") {
      throw new ConflictError("This payment has already been verified");
    }

    assertTransition({
      from: order.status,
      to: "CONFIRMED",
      orderType: order.orderType,
      paymentMethod: order.paymentMethod,
    });

    const updated = await prisma.$transaction(async (tx) => {
      const latest = await paymentRepository.findLatestAttempt(payment.id, tx);
      if (latest) {
        await paymentRepository.reviewAttempt(
          latest.id,
          { status: "VERIFIED", rejectionReason: null },
          tx,
        );
      }

      await paymentRepository.update(payment.id, { status: "VERIFIED" }, tx);

      return orderStatusRepository.updateStatus(
        orderId,
        { status: "CONFIRMED", paymentStatus: "VERIFIED" },
        tx,
      );
    });

    return toPaymentFlowResponse(updated);
  },

  /**
   * ADMIN action: the reference does not match anything she received.
   *
   * Sends the order back to PENDING so the customer can resubmit, and
   * CLEARS Payment.referenceNumber. Clearing matters: the number stays in
   * the attempt history, but releasing it from the unique index means a
   * customer who mistyped someone else's reference has not permanently
   * locked that number away from its rightful order.
   *
   * ADMIN ONLY at the route (see lib/auth.ts); the service itself stays
   * callable from scripts and from task 4's Telegram handler.
   */
  async reject(orderId: string, rawInput: unknown = {}) {
    const input = rejectPaymentSchema.parse(rawInput ?? {});
    const { order, payment } = await this.getPaymentForOrder(orderId);

    if (order.paymentMethod !== "GCASH") {
      throw new ValidationError("Only GCASH payments can be rejected");
    }
    if (!payment.referenceNumber) {
      throw new ValidationError(
        "No payment reference has been submitted for this order yet",
      );
    }

    assertTransition({
      from: order.status,
      to: "PENDING",
      orderType: order.orderType,
      paymentMethod: order.paymentMethod,
    });

    const updated = await prisma.$transaction(async (tx) => {
      const latest = await paymentRepository.findLatestAttempt(payment.id, tx);
      if (latest) {
        await paymentRepository.reviewAttempt(
          latest.id,
          { status: "REJECTED", rejectionReason: input.rejectionReason ?? null },
          tx,
        );
      }

      await paymentRepository.update(
        payment.id,
        {
          status: "REJECTED",
          rejectionReason: input.rejectionReason ?? null,
          referenceNumber: null,
          proofImageUrl: null,
        },
        tx,
      );

      return orderStatusRepository.updateStatus(
        orderId,
        { status: "PENDING", paymentStatus: "REJECTED" },
        tx,
      );
    });

    return toPaymentFlowResponse(updated);
  },

  /**
   * The full submission history for one order — what was tried, when, and
   * how each attempt was reviewed.
   *
   * ADMIN ONLY at the route. Contains no PII, but it is operational data.
   */
  async getAttemptHistory(orderId: string) {
    const { payment } = await this.getPaymentForOrder(orderId);
    const attempts = await paymentRepository.listAttempts(payment.id);

    return {
      paymentStatus: payment.status,
      currentReferenceNumber: payment.referenceNumber,
      rejectionReason: payment.rejectionReason,
      attempts: attempts.map((attempt) => ({
        referenceNumber: attempt.referenceNumber,
        status: attempt.status,
        rejectionReason: attempt.rejectionReason,
        submittedAt: attempt.createdAt,
        reviewedAt: attempt.reviewedAt,
      })),
    };
  },
};

/**
 * Shared response shaping for the payment flows: Decimals out, numbers in.
 * Mirrors toOrderResponse in order.service.ts.
 */
/**
 * The PII-free payment shape, for the two places a customer can reach:
 * GET /api/orders/[id]/payment and the POST that submits a reference.
 *
 * Built by allow-list, never by deleting fields from the order — the same
 * discipline as toPublicOrderResponse in order.service.ts. The difference
 * matters: a field added to the schema next year cannot leak in here,
 * whereas a delete-list silently stops covering it.
 *
 * `payment` is nullable because the Prisma include types it that way, even
 * though every order created since task 3 has one in the same transaction.
 */
function toPublicPaymentState(
  order: {
    orderNumber: string;
    status: OrderStatus;
    orderType: OrderType;
    paymentMethod: PaymentMethod;
    paymentStatus: PaymentStatus;
    totalAmount: unknown;
    timeSlot: { startTime: Date; endTime: Date } | null;
    items: { quantity: number; price: unknown; product: { name: string } }[];
  },
  payment: { referenceNumber: string | null; rejectionReason: string | null } | null,
) {
  return {
    orderNumber: order.orderNumber,
    status: order.status,
    orderType: order.orderType,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    totalAmount: toNumber(order.totalAmount),
    referenceNumber: payment?.referenceNumber ?? null,
    rejectionReason: payment?.rejectionReason ?? null,
    timeSlot: order.timeSlot
      ? { startTime: order.timeSlot.startTime, endTime: order.timeSlot.endTime }
      : null,
    items: order.items.map((item) => ({
      name: item.product.name,
      quantity: item.quantity,
      price: toNumber(item.price),
    })),
  };
}

function toPaymentFlowResponse<
  T extends {
    totalAmount: unknown;
    items: { price: unknown }[];
    payment?: { amount: unknown } | null;
  },
>(order: T) {
  const base = {
    ...order,
    totalAmount: toNumber(order.totalAmount),
    items: order.items.map((item) => ({ ...item, price: toNumber(item.price) })),
  };

  return order.payment
    ? {
        ...base,
        payment: { ...order.payment, amount: toNumber(order.payment.amount) },
      }
    : base;
}
