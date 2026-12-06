import type {
  OrderStatus,
  OrderType,
  PaymentMethod,
} from "@/lib/generated/prisma/client";
import { ValidationError } from "@/lib/errors";

/**
 * The allowed next statuses for each status.
 *
 * The graph alone is not the whole rule — some edges also depend on the
 * order's orderType or paymentMethod. Those extra conditions live in
 * TRANSITION_GUARDS below, so this map stays readable as the shape of the
 * happy path.
 *
 * Shape of the flow:
 *
 *   PENDING ──(COD)────────────────────────────────> CONFIRMED
 *      │                                                 │
 *      └─(GCASH: reference submitted)─┐                   │
 *                                     v                   │
 *               AWAITING_PAYMENT_VERIFICATION ──(verify)──┘
 *                      │        ^
 *          (reject)────┘        └──── customer resubmits
 *              v
 *           PENDING
 *                                CONFIRMED -> PREPARING
 *                                PREPARING -> READY_FOR_PICKUP   (PICKUP)
 *                                          -> OUT_FOR_DELIVERY   (DELIVERY)
 *                         READY_FOR_PICKUP -> COMPLETED
 *                         OUT_FOR_DELIVERY -> COMPLETED
 *
 * Every non-terminal status may also go to CANCELLED.
 */
export const ORDER_STATUS_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PENDING: ["AWAITING_PAYMENT_VERIFICATION", "CONFIRMED", "CANCELLED"],
  AWAITING_PAYMENT_VERIFICATION: ["CONFIRMED", "PENDING", "CANCELLED"],
  CONFIRMED: ["PREPARING", "CANCELLED"],
  PREPARING: ["READY_FOR_PICKUP", "OUT_FOR_DELIVERY", "CANCELLED"],
  READY_FOR_PICKUP: ["COMPLETED", "CANCELLED"],
  OUT_FOR_DELIVERY: ["COMPLETED", "CANCELLED"],
  // Terminal: an order that is finished or cancelled never moves again.
  // Re-opening one would mean re-running capacity checks and payment
  // state, so it is a new order instead.
  COMPLETED: [],
  CANCELLED: [],
};

export const TERMINAL_ORDER_STATUSES: OrderStatus[] = ["COMPLETED", "CANCELLED"];

export function isTerminalStatus(status: OrderStatus): boolean {
  return TERMINAL_ORDER_STATUSES.includes(status);
}

type TransitionContext = {
  from: OrderStatus;
  to: OrderStatus;
  orderType: OrderType;
  paymentMethod: PaymentMethod;
};

/**
 * Conditions that the graph cannot express on its own, keyed by the
 * destination status. Each returns an error message when the move is not
 * allowed, or null when it is.
 */
const TRANSITION_GUARDS: Partial<
  Record<OrderStatus, (ctx: TransitionContext) => string | null>
> = {
  // Only a GCash order has a reference to verify. A COD order has nothing
  // to wait for.
  AWAITING_PAYMENT_VERIFICATION: ({ paymentMethod }) =>
    paymentMethod === "GCASH"
      ? null
      : "Only GCASH orders can await payment verification",

  CONFIRMED: ({ from, paymentMethod }) => {
    // A GCash order must not jump straight from PENDING to CONFIRMED —
    // that would confirm an order whose payment nobody has checked. It has
    // to pass through AWAITING_PAYMENT_VERIFICATION.
    if (paymentMethod === "GCASH" && from === "PENDING") {
      return "A GCASH order must be verified before it can be confirmed; submit a payment reference first";
    }
    return null;
  },

  READY_FOR_PICKUP: ({ orderType }) =>
    orderType === "PICKUP"
      ? null
      : "Only PICKUP orders can become READY_FOR_PICKUP",

  OUT_FOR_DELIVERY: ({ orderType }) =>
    orderType === "DELIVERY"
      ? null
      : "Only DELIVERY orders can go OUT_FOR_DELIVERY",
};

/**
 * Pure check: is this move allowed? Returns the reason it is not, or null
 * when it is fine. Kept separate from the throwing version so it can be
 * exhaustively tested and reused for UI (e.g. which Telegram buttons to
 * show).
 */
export function checkTransition(ctx: TransitionContext): string | null {
  const { from, to } = ctx;

  if (from === to) {
    return `Order is already ${from}`;
  }

  if (isTerminalStatus(from)) {
    return `${from} is a final status and cannot be changed`;
  }

  if (!ORDER_STATUS_TRANSITIONS[from].includes(to)) {
    const allowed = ORDER_STATUS_TRANSITIONS[from];
    return `Cannot change status from ${from} to ${to}${
      allowed.length ? `; allowed: ${allowed.join(", ")}` : ""
    }`;
  }

  return TRANSITION_GUARDS[to]?.(ctx) ?? null;
}

/**
 * Throwing wrapper for service use. ValidationError -> 400, which is the
 * right answer for "that move is not legal for this order".
 */
export function assertTransition(ctx: TransitionContext): void {
  const reason = checkTransition(ctx);
  if (reason) {
    throw new ValidationError(reason);
  }
}

/**
 * Every status this order could legally move to right now. Intended for
 * building the admin's next-status buttons (task 4) so the bot cannot
 * offer a move the service would then reject.
 */
export function allowedNextStatuses(
  current: OrderStatus,
  orderType: OrderType,
  paymentMethod: PaymentMethod,
): OrderStatus[] {
  return ORDER_STATUS_TRANSITIONS[current].filter(
    (to) => checkTransition({ from: current, to, orderType, paymentMethod }) === null,
  );
}
