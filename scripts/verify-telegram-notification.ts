import "dotenv/config";
import { orderService } from "@/services/order.service";
import { buildOrderMessage, buildOrderButtons, notificationService } from "@/services/notification.service";
import { isTelegramConfigured } from "@/lib/telegram";
import { isWithinCallbackLimit } from "@/lib/telegram-callback";
import { prisma } from "@/lib/prisma";

/**
 * Renders the Telegram notification for real orders.
 *
 * DRY RUN by default — prints the exact message text and button layout
 * without contacting Telegram. Pass --send to actually deliver the first
 * order's message to TELEGRAM_ADMIN_CHAT_ID.
 *
 *   npx tsx scripts/verify-telegram-notification.ts
 *   npx tsx scripts/verify-telegram-notification.ts --send
 */

let failures = 0;
function check(label: string, ok: boolean, detail = "") {
  if (!ok) failures++;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${label}${detail ? ` -> ${detail}` : ""}`);
}

async function main() {
  const send = process.argv.includes("--send");
  console.log("=== verify-telegram-notification ===");
  console.log("Telegram configured:", isTelegramConfigured(), send ? "| SENDING for real" : "| dry run");

  const orders = await prisma.order.findMany({
    select: { id: true, orderNumber: true },
    orderBy: { orderNumber: "desc" },
    take: 4,
  });
  if (orders.length === 0) throw new Error("No orders in the database to render");

  for (const row of orders) {
    const order = await orderService.getOrderById(row.id);
    const text = buildOrderMessage(order);
    const buttons = buildOrderButtons(order);

    console.log(`\n${"=".repeat(62)}`);
    console.log(`${order.orderNumber}  ${order.status}  ${order.paymentMethod}/${order.orderType}`);
    console.log("=".repeat(62));
    console.log(text);
    console.log("-".repeat(62));
    console.log("buttons:");
    if (buttons.length === 0) {
      console.log("  (none — order is in a final state)");
    } else {
      for (const rowButtons of buttons) {
        console.log("  [ " + rowButtons.map((b) => b.text).join(" ] [ ") + " ]");
      }
    }

    // Assertions that matter regardless of which orders exist.
    check("no unescaped < or > survived into the body", !/<(?!\/?(b|i|code|a)\b)/.test(text.replace(/<a href="[^"]*">/g, "")), "");
    check("total is rendered with a peso sign", text.includes("₱"));
    check("every callback_data is within Telegram's 64-byte cap", buttons.flat().every((b) => isWithinCallbackLimit(b.callback_data)));
    check("message is under Telegram's 4096-char limit", text.length < 4096, `${text.length} chars`);

    const flat = buttons.flat().map((b) => b.callback_data);
    check("no duplicate buttons", new Set(flat).size === flat.length);

    if (order.status === "COMPLETED" || order.status === "CANCELLED") {
      check("final order offers no buttons", buttons.length === 0);
    }
    if (order.paymentMethod === "COD") {
      check("COD order offers no payment verify/reject", !flat.some((d) => d.startsWith("pv:") || d.startsWith("pr:")));
    }
    check(
      "no button offers a customer-driven status",
      !flat.some((d) => d.startsWith("s:a:") || d.startsWith("s:p:")),
    );
  }

  if (send) {
    console.log(`\n--- sending ${orders[0].orderNumber} to TELEGRAM_ADMIN_CHAT_ID ---`);
    const result = await notificationService.notifyNewOrder(orders[0].id);
    check("message delivered", result.ok, result.error ?? "");
  } else {
    console.log("\n(dry run — pass --send to deliver one message)");
  }

  console.log(`\n=== ${failures === 0 ? "all checks passed" : `${failures} FAILURES`} ===`);
  process.exitCode = failures === 0 ? 0 : 1;
}

main()
  .catch((e) => { console.error("verify-telegram-notification failed:", e); process.exit(1); })
  .finally(() => prisma.$disconnect());
