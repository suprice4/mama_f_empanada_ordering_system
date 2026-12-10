import type { OrderStatus } from "@/lib/generated/prisma/client";
import { CALLBACK_DATA_MAX_BYTES } from "@/lib/telegram";

/**
 * Encoding for inline-button callback_data.
 *
 * Telegram caps callback_data at 64 BYTES, which is tighter than it looks:
 * an order id is a 36-character UUID, so the prefix must be tiny. Spelling
 * the status out does not fit —
 *
 *   "st:AWAITING_PAYMENT_VERIFICATION:" + uuid = 68 bytes  (rejected)
 *
 * so every status gets a one-character code. The encoded form is
 *
 *   "s:<code>:<uuid>"   change status      -> 41 bytes
 *   "pv:<uuid>"         verify payment     -> 39 bytes
 *   "pr:<uuid>"         reject payment     -> 39 bytes
 *   "pa:<uuid>"         toggle a product   -> 39 bytes
 *
 * The codes are part of a wire format: a message sent yesterday still has
 * buttons carrying them. Never REUSE a code for a different status — add a
 * new one instead, or an old button silently performs the wrong action.
 */

const STATUS_TO_CODE: Record<OrderStatus, string> = {
  PENDING: "p",
  AWAITING_PAYMENT_VERIFICATION: "a",
  CONFIRMED: "c",
  PREPARING: "r",
  READY_FOR_PICKUP: "k",
  OUT_FOR_DELIVERY: "o",
  COMPLETED: "d",
  CANCELLED: "x",
};

const CODE_TO_STATUS = Object.fromEntries(
  Object.entries(STATUS_TO_CODE).map(([status, code]) => [code, status as OrderStatus]),
) as Record<string, OrderStatus>;

/**
 * Canned rejection reasons.
 *
 * A rejection without a reason leaves the customer resubmitting the same
 * wrong number, but asking the owner to type one would need a multi-step
 * Telegram conversation. Encoding a short code costs 2 bytes
 * ("pr:n:<uuid>" = 41 of the 64 available), so the reason rides along with
 * the button press.
 *
 * Like the status codes, these are a wire format: do not repurpose a code.
 */
export const REJECTION_REASONS = {
  n: "Reference number not found in GCash",
  a: "Amount does not match the order total",
  u: "Rejected by the shop",
} as const;

export type RejectionReasonCode = keyof typeof REJECTION_REASONS;

export type CallbackAction =
  | { kind: "status"; orderId: string; status: OrderStatus }
  | { kind: "toggleProduct"; productId: string }
  | { kind: "verifyPayment"; orderId: string }
  | { kind: "rejectPayment"; orderId: string; reason: string };

export function encodeStatusCallback(orderId: string, status: OrderStatus): string {
  return `s:${STATUS_TO_CODE[status]}:${orderId}`;
}

/**
 * Toggle, not "set to X": the button carries no desired value, only which
 * product. If it encoded `set available` and she pressed a stale button
 * from yesterday's message, it would re-apply yesterday's intent. A toggle
 * always acts on the row as it is now.
 */
export function encodeToggleProductCallback(productId: string): string {
  return `pa:${productId}`;
}

export function encodeVerifyPaymentCallback(orderId: string): string {
  return `pv:${orderId}`;
}

export function encodeRejectPaymentCallback(
  orderId: string,
  reasonCode: RejectionReasonCode = "u",
): string {
  return `pr:${reasonCode}:${orderId}`;
}

/**
 * Parses callback_data back into an action.
 *
 * Returns null for anything unrecognised rather than throwing: the payload
 * arrives from the network, and a stale button from an older deploy must
 * produce a polite "unknown action" rather than a 500 that makes Telegram
 * retry the update.
 */
export function decodeCallbackData(data: string): CallbackAction | null {
  const parts = data.split(":");

  if (parts[0] === "pa" && parts.length === 2 && parts[1]) {
    return { kind: "toggleProduct", productId: parts[1] };
  }

  if (parts[0] === "pv" && parts.length === 2 && parts[1]) {
    return { kind: "verifyPayment", orderId: parts[1] };
  }

  if (parts[0] === "pr" && parts.length === 3 && parts[1] && parts[2]) {
    const reason = REJECTION_REASONS[parts[1] as RejectionReasonCode];
    if (!reason) return null;
    return { kind: "rejectPayment", orderId: parts[2], reason };
  }

  // Older buttons, sent before reasons existed, carried no code. Still
  // honoured so a message from a previous deploy does not break.
  if (parts[0] === "pr" && parts.length === 2 && parts[1]) {
    return { kind: "rejectPayment", orderId: parts[1], reason: REJECTION_REASONS.u };
  }

  if (parts[0] === "s" && parts.length === 3 && parts[1] && parts[2]) {
    const status = CODE_TO_STATUS[parts[1]];
    if (!status) return null;
    return { kind: "status", orderId: parts[2], status };
  }

  return null;
}

/** Guard used by the tests, and cheap enough to assert when building. */
export function isWithinCallbackLimit(data: string): boolean {
  return Buffer.byteLength(data, "utf8") <= CALLBACK_DATA_MAX_BYTES;
}

/** Human labels for the buttons. */
export const STATUS_BUTTON_LABEL: Record<OrderStatus, string> = {
  PENDING: "Back to pending",
  AWAITING_PAYMENT_VERIFICATION: "Awaiting payment",
  CONFIRMED: "Confirm",
  PREPARING: "Preparing",
  READY_FOR_PICKUP: "Ready for pickup",
  OUT_FOR_DELIVERY: "Out for delivery",
  COMPLETED: "Completed",
  CANCELLED: "Cancel order",
};
