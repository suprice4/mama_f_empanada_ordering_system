/**
 * Verifies app/api/telegram/webhook by POSTing faked-but-realistic Telegram
 * updates at the running dev server.
 *
 * Telegram cannot reach localhost, so instead of a tunnel we send the exact
 * shape Telegram sends. The bot's own API calls (answerCallbackQuery) go out
 * for real and fail, because the callback_query ids here are invented —
 * that is expected and the route treats a failed notification as harmless.
 *
 *   npx tsx scripts/verify-telegram-webhook.ts
 */
import "dotenv/config";

import { prisma } from "../lib/prisma";
import { orderService } from "../services/order.service";
import { paymentService } from "../services/payment.service";
import { deleteSlotDeep } from "./_cleanup-helpers";
import {
  encodeStatusCallback,
  encodeRejectPaymentCallback,
  encodeVerifyPaymentCallback,
} from "../lib/telegram-callback";

const BASE = process.env.VERIFY_BASE_URL ?? "http://localhost:3000";
const URL = `${BASE}/api/telegram/webhook`;
const SECRET = process.env.TELEGRAM_WEBHOOK_SECRET ?? "";
const ADMIN_CHAT = process.env.TELEGRAM_ADMIN_CHAT_ID ?? "";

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

let nextId = 1;
function callbackUpdate(data: string, chatId: string = ADMIN_CHAT) {
  return {
    update_id: 100000 + nextId,
    callback_query: {
      id: `fake-callback-${nextId++}`,
      from: { id: Number(chatId) || 1, is_bot: false, first_name: "Tester" },
      message: {
        message_id: 4242,
        chat: { id: Number(chatId) || chatId, type: "private" },
        date: Math.floor(Date.now() / 1000),
      },
      data,
    },
  };
}

async function post(body: unknown, secret: string | null = SECRET) {
  const res = await fetch(URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(secret === null ? {} : { "X-Telegram-Bot-Api-Secret-Token": secret }),
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text);
  } catch {
    /* leave empty */
  }
  return { status: res.status, json, text };
}

async function main() {
  if (!SECRET || !ADMIN_CHAT) {
    console.error("TELEGRAM_WEBHOOK_SECRET and TELEGRAM_ADMIN_CHAT_ID must be set");
    process.exit(1);
  }

  console.log(`\n=== the door: the secret header ===`);
  const noHeader = await post(callbackUpdate("s:c:x"), null);
  check("missing secret header is 401", noHeader.status === 401, String(noHeader.status));

  const wrongHeader = await post(callbackUpdate("s:c:x"), `${SECRET}x`);
  check("wrong secret is 401", wrongHeader.status === 401, String(wrongHeader.status));

  const shortHeader = await post(callbackUpdate("s:c:x"), "a");
  check(
    "secret of the wrong length is 401, not a crash",
    shortHeader.status === 401,
    String(shortHeader.status),
  );

  console.log(`\n=== past the door: everything gets a 200 ===`);
  const notCallback = await post({ update_id: 1, message: { text: "hello" } });
  check(
    "a plain message is acknowledged, not retried",
    notCallback.status === 200,
    String(notCallback.json.detail ?? notCallback.status),
  );

  const badJson = await post("{not json");
  check("malformed JSON is acknowledged", badJson.status === 200, String(badJson.json.detail));

  const strangerChat = await post(callbackUpdate("s:c:x", "999999999"));
  check(
    "a press from another chat changes nothing",
    strangerChat.status === 200 &&
      String(strangerChat.json.detail).includes("not allowlisted"),
    String(strangerChat.json.detail),
  );

  const junk = await post(callbackUpdate("totally-made-up"));
  check(
    "undecodable callback_data is a toast, not a 500",
    junk.status === 200 && String(junk.json.detail).includes("undecodable"),
    String(junk.json.detail),
  );

  // Its own slot and its own orders. Driving whatever orders happen to be in
  // the database meant the GCash half silently SKIPped, and each run burned
  // one PENDING order for good by confirming it.
  const product = await prisma.product.findFirst({
    where: { isArchived: false, isAvailable: true },
  });
  if (!product) throw new Error("Need one available product");

  const slotStart = new Date(Date.now() + 320 * 86_400_000);
  slotStart.setUTCMinutes(0, 0, 0);
  const slot = await prisma.timeSlot.create({
    data: {
      startTime: slotStart,
      endTime: new Date(slotStart.getTime() + 3_600_000),
      maxOrders: 10,
    },
  });

  try {
  console.log(`\n=== a real status change ===`);
  const cod = await orderService.createOrder({
    customerName: "Webhook Test COD",
    customerPhone: "09170000001",
    orderType: "PICKUP",
    timeSlotId: slot.id,
    paymentMethod: "COD",
    items: [{ productId: product.id, quantity: 1 }],
  });

  {
    console.log(`  using ${cod.orderNumber} (${cod.orderType}, ${cod.status})`);
    const confirm = await post(callbackUpdate(encodeStatusCallback(cod.id, "CONFIRMED")));
    check(
      "PENDING -> CONFIRMED is handled",
      confirm.status === 200 && String(confirm.json.detail).includes("handled: status"),
      String(confirm.json.detail),
    );
    const after = await prisma.order.findUnique({ where: { id: cod.id } });
    check("the database really moved", after?.status === "CONFIRMED", String(after?.status));

    // An illegal move must be refused in the toast, but still answered 200
    // so Telegram does not redeliver the press over and over.
    const illegal = cod.orderType === "PICKUP" ? "OUT_FOR_DELIVERY" : "READY_FOR_PICKUP";
    const refused = await post(callbackUpdate(encodeStatusCallback(cod.id, illegal)));
    check(
      `an illegal ${illegal} is refused with a 200`,
      refused.status === 200 && String(refused.json.detail).includes("refused"),
      String(refused.json.detail),
    );
    const stillConfirmed = await prisma.order.findUnique({ where: { id: cod.id } });
    check(
      "the refused move left the order alone",
      stillConfirmed?.status === "CONFIRMED",
      String(stillConfirmed?.status),
    );

    // A COD order has no payment to verify; the guard must catch it.
    const wrongVerify = await post(callbackUpdate(encodeVerifyPaymentCallback(cod.id)));
    check(
      "verifying a COD order is refused",
      wrongVerify.status === 200 && String(wrongVerify.json.detail).includes("refused"),
      String(wrongVerify.json.detail),
    );
  }

  console.log(`\n=== a real GCash decision ===`);
  const gcashCreated = await orderService.createOrder({
    customerName: "Webhook Test GCash",
    customerPhone: "09170000002",
    orderType: "PICKUP",
    timeSlotId: slot.id,
    paymentMethod: "GCASH",
    items: [{ productId: product.id, quantity: 2 }],
  });
  // Submitting a reference is what moves it to AWAITING_PAYMENT_VERIFICATION,
  // the only state in which the verify/reject buttons are offered.
  await paymentService.submitReference(gcashCreated.id, {
    referenceNumber: `WEBHOOK${Date.now().toString().slice(-8)}`,
  });
  const gcash = await prisma.order.findUniqueOrThrow({
    where: { id: gcashCreated.id },
  });

  {
    console.log(`  using ${gcash.orderNumber} (${gcash.status})`);
    const rejected = await post(
      callbackUpdate(encodeRejectPaymentCallback(gcash.id, "a")),
    );
    check(
      "reject-with-reason is handled",
      rejected.status === 200 &&
        String(rejected.json.detail).includes("handled: rejectPayment"),
      String(rejected.json.detail),
    );
    const back = await prisma.order.findUnique({
      where: { id: gcash.id },
      include: { payment: { include: { attempts: true } } },
    });
    check("the order went back to PENDING for a resubmit", back?.status === "PENDING", String(back?.status));
    check(
      "the reference was freed from the unique index",
      back?.payment?.referenceNumber === null,
      String(back?.payment?.referenceNumber),
    );
    const latest = back?.payment?.attempts.at(-1);
    check(
      "the canned reason was recorded on the attempt",
      latest?.rejectionReason === "Amount does not match the order total",
      String(latest?.rejectionReason),
    );
  }

  } finally {
    // Always, even when a check fails: a leftover full slot is what makes the
    // *next* script fail for a reason that looks unrelated.
    await deleteSlotDeep(slot.id);
    console.log("  cleaned up the throwaway slot and its orders");
  }

  console.log(`\n=== ${passed} passed, ${failed} failed ===\n`);
  await prisma.$disconnect();
  process.exit(failed === 0 ? 0 : 1);
}

main().catch(async (error) => {
  console.error(error);
  await prisma.$disconnect();
  process.exit(1);
});
