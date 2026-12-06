import {
  encodeStatusCallback,
  encodeVerifyPaymentCallback,
  encodeRejectPaymentCallback,
  REJECTION_REASONS,
  decodeCallbackData,
  isWithinCallbackLimit,
  STATUS_BUTTON_LABEL,
} from "@/lib/telegram-callback";
import { CALLBACK_DATA_MAX_BYTES } from "@/lib/telegram";
import type { OrderStatus } from "@/lib/generated/prisma/client";

/** Pure logic, no network and no database. */

let failures = 0;
function check(label: string, ok: boolean, detail = "") {
  if (!ok) failures++;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${label}${detail ? ` -> ${detail}` : ""}`);
}

const STATUSES = Object.keys(STATUS_BUTTON_LABEL) as OrderStatus[];
// A worst-case UUID: every id is 36 chars, so length does not vary.
const UUID = "ffffffff-ffff-4fff-bfff-ffffffffffff";

console.log("=== verify-telegram-callback ===\n");

console.log(`--- every payload fits Telegram's ${CALLBACK_DATA_MAX_BYTES}-byte cap ---`);
for (const status of STATUSES) {
  const data = encodeStatusCallback(UUID, status);
  const bytes = Buffer.byteLength(data, "utf8");
  check(`${status.padEnd(30)} ${bytes} bytes`, isWithinCallbackLimit(data), data);
}
for (const [label, data] of [
  ["verifyPayment", encodeVerifyPaymentCallback(UUID)],
  ["rejectPayment (no reason)", encodeRejectPaymentCallback(UUID)],
  ["rejectPayment (not found)", encodeRejectPaymentCallback(UUID, "n")],
  ["rejectPayment (wrong amount)", encodeRejectPaymentCallback(UUID, "a")],
] as const) {
  check(`${label.padEnd(30)} ${Buffer.byteLength(data, "utf8")} bytes`, isWithinCallbackLimit(data), data);
}

console.log("\n--- spelling the status out would NOT fit (why codes exist) ---");
const naive = `st:AWAITING_PAYMENT_VERIFICATION:${UUID}`;
check(`naive form is ${Buffer.byteLength(naive, "utf8")} bytes, over the cap`, !isWithinCallbackLimit(naive));

console.log("\n--- round trip ---");
for (const status of STATUSES) {
  const decoded = decodeCallbackData(encodeStatusCallback(UUID, status));
  check(
    `${status} survives encode/decode`,
    decoded?.kind === "status" && decoded.status === status && decoded.orderId === UUID,
    JSON.stringify(decoded),
  );
}
const v = decodeCallbackData(encodeVerifyPaymentCallback(UUID));
check("verify round trip", v?.kind === "verifyPayment" && v.orderId === UUID);
const r = decodeCallbackData(encodeRejectPaymentCallback(UUID, "n"));
check(
  "reject round trip carries the reason",
  r?.kind === "rejectPayment" &&
    r.orderId === UUID &&
    r.reason === REJECTION_REASONS.n,
);

// A button sent before reasons existed must still work, not 500.
const rLegacy = decodeCallbackData(`pr:${UUID}`);
check(
  "legacy 2-part reject still decodes",
  rLegacy?.kind === "rejectPayment" &&
    rLegacy.orderId === UUID &&
    rLegacy.reason === REJECTION_REASONS.u,
);

check("unknown reason code is refused", decodeCallbackData(`pr:z:${UUID}`) === null);

console.log("\n--- status codes are unique (a clash would fire the wrong action) ---");
const codes = STATUSES.map((s) => encodeStatusCallback(UUID, s).split(":")[1]);
check(`${codes.length} statuses, ${new Set(codes).size} distinct codes`, new Set(codes).size === codes.length, codes.join(","));

console.log("\n--- junk decodes to null, never throws ---");
for (const bad of ["", "nonsense", "s:", "s:zz:" + UUID, "s:" + UUID, "pv", "pv:", "pz:" + UUID, "s:c:" + UUID + ":extra", "::", "s:c"]) {
  let threw = false;
  let result: unknown;
  try { result = decodeCallbackData(bad); } catch { threw = true; }
  const expectedNull = bad !== "s:c:" + UUID;
  check(`${JSON.stringify(bad).padEnd(48)} -> ${threw ? "THREW" : JSON.stringify(result)}`, !threw && (expectedNull ? result === null : true));
}

console.log("\n--- every status has a button label ---");
for (const status of STATUSES) {
  check(`${status} labelled`, typeof STATUS_BUTTON_LABEL[status] === "string" && STATUS_BUTTON_LABEL[status].length > 0, STATUS_BUTTON_LABEL[status]);
}

console.log(`\n=== ${failures === 0 ? "all checks passed" : `${failures} FAILURES`} ===`);
process.exit(failures === 0 ? 0 : 1);
