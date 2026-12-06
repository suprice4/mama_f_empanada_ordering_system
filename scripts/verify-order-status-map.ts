import {
  ORDER_STATUS_TRANSITIONS,
  checkTransition,
  allowedNextStatuses,
  isTerminalStatus,
} from "@/lib/order-status";
import type { OrderStatus, OrderType, PaymentMethod } from "@/lib/generated/prisma/client";

/**
 * Pure logic — no database. Walks every status pair against every
 * orderType/paymentMethod combination and prints the full matrix, then
 * asserts the rules that matter.
 */

const STATUSES = Object.keys(ORDER_STATUS_TRANSITIONS) as OrderStatus[];
const TYPES: OrderType[] = ["PICKUP", "DELIVERY"];
const METHODS: PaymentMethod[] = ["COD", "GCASH"];

let failures = 0;
function assert(label: string, condition: boolean, detail = "") {
  if (!condition) failures++;
  console.log(`  ${condition ? "PASS" : "FAIL"}  ${label}${detail ? ` -> ${detail}` : ""}`);
}

console.log("=== verify-order-status-map ===\n");

console.log("--- allowed moves per starting status, by order shape ---");
for (const type of TYPES) {
  for (const method of METHODS) {
    console.log(`\n  ${type} / ${method}`);
    for (const from of STATUSES) {
      const allowed = allowedNextStatuses(from, type, method);
      console.log(`    ${from.padEnd(30)} -> ${allowed.length ? allowed.join(", ") : "(final)"}`);
    }
  }
}

console.log("\n--- terminal statuses never move ---");
for (const from of ["COMPLETED", "CANCELLED"] as OrderStatus[]) {
  assert(`${from} is terminal`, isTerminalStatus(from));
  for (const type of TYPES) {
    for (const method of METHODS) {
      assert(
        `${from} has no legal move (${type}/${method})`,
        allowedNextStatuses(from, type, method).length === 0,
      );
    }
  }
}

console.log("\n--- every non-terminal status can be cancelled ---");
for (const from of STATUSES.filter((s) => !isTerminalStatus(s))) {
  for (const type of TYPES) {
    for (const method of METHODS) {
      assert(
        `${from} -> CANCELLED (${type}/${method})`,
        checkTransition({ from, to: "CANCELLED", orderType: type, paymentMethod: method }) === null,
      );
    }
  }
}

console.log("\n--- GCash cannot skip verification ---");
assert(
  "GCASH PENDING -> CONFIRMED is blocked",
  checkTransition({ from: "PENDING", to: "CONFIRMED", orderType: "PICKUP", paymentMethod: "GCASH" }) !== null,
  checkTransition({ from: "PENDING", to: "CONFIRMED", orderType: "PICKUP", paymentMethod: "GCASH" }) ?? "",
);
assert(
  "COD PENDING -> CONFIRMED is allowed",
  checkTransition({ from: "PENDING", to: "CONFIRMED", orderType: "PICKUP", paymentMethod: "COD" }) === null,
);
assert(
  "GCASH AWAITING -> CONFIRMED is allowed (after verify)",
  checkTransition({ from: "AWAITING_PAYMENT_VERIFICATION", to: "CONFIRMED", orderType: "PICKUP", paymentMethod: "GCASH" }) === null,
);
assert(
  "COD cannot await payment verification",
  checkTransition({ from: "PENDING", to: "AWAITING_PAYMENT_VERIFICATION", orderType: "PICKUP", paymentMethod: "COD" }) !== null,
);

console.log("\n--- rejection loops back to PENDING for resubmission ---");
assert(
  "AWAITING -> PENDING is allowed",
  checkTransition({ from: "AWAITING_PAYMENT_VERIFICATION", to: "PENDING", orderType: "PICKUP", paymentMethod: "GCASH" }) === null,
);
assert(
  "and PENDING -> AWAITING again, so the loop can repeat",
  checkTransition({ from: "PENDING", to: "AWAITING_PAYMENT_VERIFICATION", orderType: "PICKUP", paymentMethod: "GCASH" }) === null,
);

console.log("\n--- fulfilment branch follows orderType ---");
assert(
  "PICKUP -> READY_FOR_PICKUP allowed",
  checkTransition({ from: "PREPARING", to: "READY_FOR_PICKUP", orderType: "PICKUP", paymentMethod: "COD" }) === null,
);
assert(
  "DELIVERY -> READY_FOR_PICKUP blocked",
  checkTransition({ from: "PREPARING", to: "READY_FOR_PICKUP", orderType: "DELIVERY", paymentMethod: "COD" }) !== null,
);
assert(
  "DELIVERY -> OUT_FOR_DELIVERY allowed",
  checkTransition({ from: "PREPARING", to: "OUT_FOR_DELIVERY", orderType: "DELIVERY", paymentMethod: "COD" }) === null,
);
assert(
  "PICKUP -> OUT_FOR_DELIVERY blocked",
  checkTransition({ from: "PREPARING", to: "OUT_FOR_DELIVERY", orderType: "PICKUP", paymentMethod: "COD" }) !== null,
);

console.log("\n--- no status may transition to itself ---");
for (const s of STATUSES) {
  assert(`${s} -> ${s} blocked`, checkTransition({ from: s, to: s, orderType: "PICKUP", paymentMethod: "COD" }) !== null);
}

console.log("\n--- backwards moves are blocked ---");
const backwards: [OrderStatus, OrderStatus][] = [
  ["COMPLETED", "PREPARING"],
  ["CANCELLED", "PENDING"],
  ["PREPARING", "CONFIRMED"],
  ["READY_FOR_PICKUP", "PREPARING"],
  ["CONFIRMED", "PENDING"],
  ["OUT_FOR_DELIVERY", "READY_FOR_PICKUP"],
];
for (const [from, to] of backwards) {
  assert(`${from} -> ${to} blocked`, checkTransition({ from, to, orderType: "PICKUP", paymentMethod: "COD" }) !== null);
}

console.log("\n--- every status is reachable from PENDING ---");
for (const type of TYPES) {
  for (const method of METHODS) {
    const seen = new Set<OrderStatus>(["PENDING"]);
    const queue: OrderStatus[] = ["PENDING"];
    while (queue.length) {
      const cur = queue.shift()!;
      for (const next of allowedNextStatuses(cur, type, method)) {
        if (!seen.has(next)) { seen.add(next); queue.push(next); }
      }
    }

    // Statuses this order shape SHOULD never reach:
    //  - the other fulfilment branch (PICKUP has no OUT_FOR_DELIVERY)
    //  - payment verification, for COD (there is nothing to verify)
    const expectedUnreachable = new Set<OrderStatus>([
      type === "PICKUP" ? "OUT_FOR_DELIVERY" : "READY_FOR_PICKUP",
    ]);
    if (method === "COD") expectedUnreachable.add("AWAITING_PAYMENT_VERIFICATION");

    const unreachable = STATUSES.filter((s) => !seen.has(s) && !expectedUnreachable.has(s));
    assert(
      `${type}/${method}: no dead-end statuses`,
      unreachable.length === 0,
      unreachable.join(", ") || `all reachable (bar ${[...expectedUnreachable].join(", ")})`,
    );
  }
}

const total = STATUSES.length * STATUSES.length * TYPES.length * METHODS.length;
console.log(`\n=== ${failures === 0 ? "all assertions passed" : `${failures} FAILURES`} (matrix covers ${total} combinations) ===`);
process.exit(failures === 0 ? 0 : 1);
