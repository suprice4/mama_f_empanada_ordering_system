/**
 * Order status, written for the customer.
 *
 * There are already two label maps — STATUS_BUTTON_LABEL in
 * lib/telegram-callback.ts and STATUS_TEXT in notification.service.ts —
 * and this is a third rather than a reuse of either, on purpose. Those two
 * are written for my mother: "Awaiting payment verification" tells her
 * exactly what she has to do. A customer reading that learns nothing; they
 * need "We are checking your GCash payment".
 *
 * Same data, different audience. Collapsing them would force one wording
 * to serve both and it would end up serving neither.
 */
import type { OrderStatus, OrderType, PaymentMethod } from "@/lib/generated/prisma/enums";

type StatusCopy = { label: string; detail: string };

export const CUSTOMER_STATUS: Record<OrderStatus, StatusCopy> = {
  PENDING: {
    label: "Order received",
    detail: "Mama F has your order and will confirm it shortly.",
  },
  AWAITING_PAYMENT_VERIFICATION: {
    label: "Checking your payment",
    detail:
      "We received your GCash reference and Mama F is checking it by hand. This can take a little while.",
  },
  CONFIRMED: {
    label: "Confirmed",
    detail: "Your order is confirmed. We will start baking in time for your slot.",
  },
  PREPARING: {
    label: "Being made",
    detail: "Your empanadas are being made fresh right now.",
  },
  READY_FOR_PICKUP: {
    label: "Ready for pickup",
    detail: "Your order is packed and waiting for you.",
  },
  OUT_FOR_DELIVERY: {
    label: "Out for delivery",
    detail: "Your order is on its way to you.",
  },
  COMPLETED: {
    label: "Completed",
    detail: "Thank you for ordering. We hope you enjoyed them.",
  },
  CANCELLED: {
    label: "Cancelled",
    detail:
      "This order was cancelled. If that is unexpected, please message us with your order number.",
  },
};

/**
 * The steps to draw, for this kind of order.
 *
 * Built from the order's own type and payment method rather than being one
 * fixed list, because the journeys genuinely differ: a COD order never
 * passes through payment verification, and a pickup order never goes out
 * for delivery. Showing a step that can never happen makes a customer
 * wait for something that is not coming.
 *
 * This mirrors the real transitions in lib/order-status.ts, which is the
 * authority — this is only what to *draw*. If the two ever disagree, that
 * one is right.
 */
export function customerTimeline(
  orderType: OrderType,
  paymentMethod: PaymentMethod,
): OrderStatus[] {
  return [
    "PENDING",
    ...(paymentMethod === "GCASH" ? (["AWAITING_PAYMENT_VERIFICATION"] as const) : []),
    "CONFIRMED",
    "PREPARING",
    orderType === "DELIVERY" ? "OUT_FOR_DELIVERY" : "READY_FOR_PICKUP",
    "COMPLETED",
  ];
}

/**
 * How far along an order is: the index of its status in its own timeline.
 *
 * -1 for CANCELLED, which is not a point on the line but a departure from
 * it. The caller draws that case separately rather than trying to place it.
 */
export function timelinePosition(
  status: OrderStatus,
  timeline: OrderStatus[],
): number {
  return timeline.indexOf(status);
}

/** CANCELLED is the only status the timeline cannot represent. */
export function isOffTimeline(status: OrderStatus): boolean {
  return status === "CANCELLED";
}
