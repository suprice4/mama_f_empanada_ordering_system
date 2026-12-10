import { orderService } from "@/services/order.service";
import { productService } from "@/services/product.service";
import { allowedNextStatuses } from "@/lib/order-status";
import {
  sendMessage,
  editMessage,
  escapeHtml,
  isTelegramConfigured,
  type InlineKeyboardButton,
} from "@/lib/telegram";
import {
  encodeStatusCallback,
  encodeVerifyPaymentCallback,
  encodeRejectPaymentCallback,
  encodeToggleProductCallback,
  STATUS_BUTTON_LABEL,
} from "@/lib/telegram-callback";
import type { OrderStatus } from "@/lib/generated/prisma/client";

/**
 * Telegram notifications for the shop owner. This is effectively her admin
 * screen: the message carries every detail she needs, and the buttons are
 * how she verifies GCash payments and advances the order.
 *
 * The shop is in the Philippines but the server may run anywhere, so every
 * time is rendered in Asia/Manila explicitly. A UTC timestamp on a pickup
 * slot would be eight hours wrong and look plausible.
 */
const SHOP_TIME_ZONE = "Asia/Manila";

type OrderForMessage = Awaited<ReturnType<typeof orderService.getOrderById>>;

function formatPeso(amount: number): string {
  return `₱${amount.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatSlot(start: Date, end: Date): string {
  const day = start.toLocaleDateString("en-PH", {
    timeZone: SHOP_TIME_ZONE,
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  const time = (d: Date) =>
    d.toLocaleTimeString("en-PH", {
      timeZone: SHOP_TIME_ZONE,
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    });
  return `${day}, ${time(start)} – ${time(end)}`;
}

/** Just the day, for the rollover message: the hour is not the point. */
function formatSlotDay(date: Date): string {
  return date.toLocaleDateString("en-PH", {
    timeZone: SHOP_TIME_ZONE,
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

const STATUS_TEXT: Record<OrderStatus, string> = {
  PENDING: "Pending",
  AWAITING_PAYMENT_VERIFICATION: "Awaiting payment verification",
  CONFIRMED: "Confirmed",
  PREPARING: "Preparing",
  READY_FOR_PICKUP: "Ready for pickup",
  OUT_FOR_DELIVERY: "Out for delivery",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

/**
 * Builds the message body.
 *
 * Every interpolated customer value goes through escapeHtml: a name or
 * address containing &, < or > would make Telegram reject the whole
 * message as malformed HTML, losing the notification entirely.
 */
export function buildOrderMessage(order: OrderForMessage): string {
  const lines: string[] = [];

  lines.push(`<b>${escapeHtml(order.orderNumber)}</b> — ${STATUS_TEXT[order.status]}`);
  lines.push("");

  lines.push(`<b>${escapeHtml(order.customerName)}</b>`);
  lines.push(`📞 ${escapeHtml(order.customerPhone)}`);

  if (order.orderType === "DELIVERY") {
    lines.push(`🛵 <b>Delivery</b>`);
    lines.push(`📍 ${escapeHtml(order.deliveryAddress ?? "(no address given)")}`);
  } else {
    lines.push(`🏠 <b>Pickup</b>`);
  }

  if (order.timeSlot) {
    lines.push(`🕒 ${escapeHtml(formatSlot(order.timeSlot.startTime, order.timeSlot.endTime))}`);
  }

  lines.push("");
  lines.push("<b>Order</b>");
  for (const item of order.items) {
    const name = escapeHtml(item.product?.name ?? "(unknown item)");
    lines.push(`• ${item.quantity} × ${name} — ${formatPeso(item.price * item.quantity)}`);
  }
  lines.push(`<b>Total: ${formatPeso(order.totalAmount)}</b>`);

  lines.push("");
  if (order.paymentMethod === "GCASH") {
    lines.push(`💳 <b>GCash</b> — ${STATUS_TEXT_PAYMENT[order.paymentStatus]}`);
    const reference = order.payment?.referenceNumber;
    if (reference) {
      // <code> makes it tappable-to-copy in Telegram, so she can paste it
      // straight into the GCash app to check.
      lines.push(`Reference: <code>${escapeHtml(reference)}</code>`);
    } else {
      lines.push("<i>No reference submitted yet.</i>");
    }
    if (order.payment?.proofImageUrl) {
      lines.push(`<a href="${escapeHtml(order.payment.proofImageUrl)}">Screenshot</a>`);
    }
    if (order.payment?.rejectionReason) {
      lines.push(`Last rejection: ${escapeHtml(order.payment.rejectionReason)}`);
    }
  } else {
    lines.push("💵 <b>Cash on delivery</b>");
  }

  return lines.join("\n");
}

const STATUS_TEXT_PAYMENT: Record<string, string> = {
  PENDING: "not yet verified",
  VERIFIED: "verified ✅",
  REJECTED: "rejected ❌",
};

/**
 * Builds the inline keyboard.
 *
 * Derived from allowedNextStatuses, so the bot can never offer a move the
 * service would then reject — the two cannot drift apart.
 *
 * Two statuses are excluded even when legal, because they are not hers to
 * make:
 *   - AWAITING_PAYMENT_VERIFICATION happens when the CUSTOMER submits a
 *     reference.
 *   - PENDING is reached by rejecting a payment, which has its own button.
 */
export function buildOrderButtons(order: OrderForMessage): InlineKeyboardButton[][] {
  const rows: InlineKeyboardButton[][] = [];

  const awaitingVerification =
    order.paymentMethod === "GCASH" &&
    order.status === "AWAITING_PAYMENT_VERIFICATION" &&
    Boolean(order.payment?.referenceNumber);

  if (awaitingVerification) {
    rows.push([
      { text: "✅ Verify payment", callback_data: encodeVerifyPaymentCallback(order.id) },
    ]);
    // Two specific reasons rather than a bare "Reject": the reason is shown
    // to the customer, and "reference not found" versus "wrong amount" tells
    // them what to actually fix.
    rows.push([
      { text: "❌ Not found", callback_data: encodeRejectPaymentCallback(order.id, "n") },
      { text: "❌ Wrong amount", callback_data: encodeRejectPaymentCallback(order.id, "a") },
    ]);
  }

  const customerDriven: OrderStatus[] = ["AWAITING_PAYMENT_VERIFICATION", "PENDING"];
  const next = allowedNextStatuses(order.status, order.orderType, order.paymentMethod)
    .filter((status) => !customerDriven.includes(status))
    .filter((status) => status !== "CANCELLED");

  if (next.length > 0) {
    rows.push(
      next.map((status) => ({
        text: STATUS_BUTTON_LABEL[status],
        callback_data: encodeStatusCallback(order.id, status),
      })),
    );
  }

  // Cancel sits on its own row so it is not tapped by accident next to a
  // routine "Preparing".
  const canCancel = allowedNextStatuses(order.status, order.orderType, order.paymentMethod).includes("CANCELLED");
  if (canCancel) {
    rows.push([
      { text: "🚫 Cancel order", callback_data: encodeStatusCallback(order.id, "CANCELLED") },
    ]);
  }

  return rows;
}

export const notificationService = {
  /**
   * Announces a new order.
   *
   * Returns a result instead of throwing, and is intended to be called
   * from `after()` so it runs once the customer already has their
   * response. A notification problem must never surface as a failed order.
   */
  async notifyNewOrder(orderId: string): Promise<{ ok: boolean; error?: string }> {
    if (!isTelegramConfigured()) {
      // Normal in dev and in the verification scripts: no token, no noise.
      return { ok: false, error: "Telegram is not configured" };
    }

    try {
      const order = await orderService.getOrderById(orderId);
      const result = await sendMessage({
        text: `🆕 <b>New order</b>\n\n${buildOrderMessage(order)}`,
        buttons: buildOrderButtons(order),
      });
      return result.ok ? { ok: true } : { ok: false, error: result.error };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error("notifyNewOrder failed:", message);
      return { ok: false, error: message };
    }
  },

  /**
   * Announces that a customer has submitted a GCash reference.
   *
   * This was missing, and it broke the GCash flow in practice. The only
   * notification was notifyNewOrder, sent while the order is still PENDING
   * — so the message said "No reference submitted yet" and carried no
   * verify/reject buttons, because buildOrderButtons only offers those
   * once the status is AWAITING_PAYMENT_VERIFICATION. When the customer
   * then paid, nothing told my mother. The money arrived and the order sat
   * there, and the only way she saw the reference was by pressing an
   * unrelated button, which happens to refresh the message.
   *
   * A NEW message rather than editing the old one, deliberately: editing
   * is silent. Telegram does not notify anyone about an edit, so she would
   * have to already be looking at the chat to notice. A payment waiting on
   * her is exactly the thing that must buzz her phone.
   *
   * The buttons come from the same builder as everywhere else, so the
   * verify and reject actions appear automatically now that the status has
   * moved.
   */
  async notifyPaymentReference(
    orderId: string,
  ): Promise<{ ok: boolean; error?: string }> {
    if (!isTelegramConfigured()) {
      return { ok: false, error: "Telegram is not configured" };
    }

    try {
      const order = await orderService.getOrderById(orderId);
      const result = await sendMessage({
        text: `💸 <b>Payment submitted</b>\n\n${buildOrderMessage(order)}`,
        buttons: buildOrderButtons(order),
      });
      return result.ok ? { ok: true } : { ok: false, error: result.error };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error("notifyPaymentReference failed:", message);
      return { ok: false, error: message };
    }
  },

  /**
   * Rewrites an existing message after a button press, so the text and the
   * buttons match the order's new state rather than offering a move that is
   * no longer legal.
   */
  async refreshOrderMessage(options: {
    orderId: string;
    chatId: string | number;
    messageId: number;
    prefix?: string;
  }): Promise<{ ok: boolean; error?: string }> {
    try {
      const order = await orderService.getOrderById(options.orderId);
      const prefix = options.prefix ? `${options.prefix}\n\n` : "";
      const result = await editMessage({
        chatId: options.chatId,
        messageId: options.messageId,
        text: `${prefix}${buildOrderMessage(order)}`,
        buttons: buildOrderButtons(order),
      });
      return result.ok ? { ok: true } : { ok: false, error: result.error };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error("refreshOrderMessage failed:", message);
      return { ok: false, error: message };
    }
  },

  /**
   * Reports a rollover run, but only when there is something to say.
   *
   * The job runs every night and the normal outcome is "two more days
   * opened". A message for that every morning would be noise in the chat
   * she also uses to run the shop, and noise is how a real alert gets
   * ignored. So:
   *
   *   - runway below LOW_RUNWAY_DAYS -> ALARM, every run until it is fixed
   *   - slots created, runway healthy -> one quiet line
   *   - nothing created, runway healthy -> nothing at all
   *
   * The honest limit, written here so I do not forget it: a cron that
   * never fires cannot send anything. This catches a job that is running
   * and failing, not a job that stopped being scheduled. For that the
   * runway in the message is the real signal — if the number stops going
   * up, something is wrong upstream of this code.
   */
  async notifyRollover(result: {
    created: number;
    bookable: number;
    runwayDays: number;
    lastSlotAt: string | null;
    healthy: boolean;
  }) {
    if (!isTelegramConfigured()) {
      return { ok: false as const, error: "Telegram is not configured" };
    }

    if (result.healthy && result.created === 0) {
      // Nothing happened and nothing is wrong. Staying quiet IS the
      // behaviour here, so it reports a skip rather than a failure.
      return { ok: true as const, skipped: true as const };
    }

    const until = result.lastSlotAt
      ? formatSlotDay(new Date(result.lastSlotAt))
      : "none";

    const text = result.healthy
      ? [
          `\u{1F5D3} <b>Order times opened</b>`,
          `${result.created} new slot(s). Customers can now book up to ${until}.`,
        ].join("\n")
      : [
          `\u{26A0} <b>Order times are running out</b>`,
          "",
          `Only ${result.bookable} slot(s) left, the last on ${until}.`,
          `That is ${result.runwayDays} day(s) of runway.`,
          "",
          "When they run out, the website cannot take any order at all.",
          "Prince needs to look at this.",
        ].join("\n");

    const sent = await sendMessage({ text });

    return sent.ok
      ? { ok: true as const, skipped: false as const }
      : { ok: false as const, error: sent.error };
  },

  /**
   * Sends her the menu with a toggle button per product.
   *
   * This is the answer to a real gap: `isAvailable` existed from the
   * start, but the only way to change it was PATCH
   * /api/products/:id/availability with an admin bearer token — my laptop,
   * in other words. So when she ran out of ham and cheese on a Saturday,
   * the site kept selling it. Telegram is already her admin screen; this
   * makes the switch reachable from it.
   *
   * A fresh message each time rather than editing an old one, because
   * /menu is how she asks for it and an edit somewhere up the chat is not
   * an answer.
   */
  async sendProductMenu(chatId?: string) {
    if (!isTelegramConfigured()) {
      return { ok: false as const, error: "Telegram is not configured" };
    }

    const products = await productService.getOwnerMenu();

    const result = await sendMessage({
      chatId,
      text: buildMenuMessage(products),
      buttons: buildMenuButtons(products),
    });

    return result.ok ? { ok: true as const } : { ok: false as const, error: result.error };
  },

  /**
   * Rewrites the menu message in place after a toggle, so the buttons show
   * the state she just set.
   *
   * In place, unlike a payment notification: she is looking at this
   * message right now, so the change belongs where her eyes already are. A
   * Telegram edit does not push a notification, which is exactly right
   * here and exactly wrong for a new order.
   */
  async refreshProductMenu(options: {
    chatId: string;
    messageId: number;
    prefix?: string;
  }) {
    if (!isTelegramConfigured()) {
      return { ok: false as const, error: "Telegram is not configured" };
    }

    try {
      const products = await productService.getOwnerMenu();
      const body = buildMenuMessage(products);

      const result = await editMessage({
        chatId: options.chatId,
        messageId: options.messageId,
        text: options.prefix
          ? `${escapeHtml(options.prefix)}\n\n${body}`
          : body,
        buttons: buildMenuButtons(products),
      });

      return result.ok ? { ok: true as const } : { ok: false as const, error: result.error };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error("refreshProductMenu failed:", message);
      return { ok: false as const, error: message };
    }
  },
};

type OwnerMenuProduct = Awaited<ReturnType<typeof productService.getOwnerMenu>>[number];

/** The menu as text: what is on sale and what is switched off. */
function buildMenuMessage(products: OwnerMenuProduct[]): string {
  if (products.length === 0) {
    return "🧾 <b>Menu</b>\n\nThere are no products yet.";
  }

  const lines = products.map((product) => {
    const mark = product.isAvailable ? "✅" : "🚫";
    const state = product.isAvailable ? "on sale" : "sold out";
    return `${mark} <b>${escapeHtml(product.name)}</b> — ${formatPeso(product.price)} (${state})`;
  });

  const soldOut = products.filter((product) => !product.isAvailable).length;

  return [
    "🧾 <b>Menu</b>",
    "",
    ...lines,
    "",
    soldOut > 0
      ? `${soldOut} item(s) hidden from the website right now.`
      : "Everything is on sale.",
    "Tap an item to switch it on or off.",
  ].join("\n");
}

/**
 * One button per product, one per row.
 *
 * One per row on purpose: the label has to carry the name AND the state,
 * and two of those side by side are unreadable on a phone. She is tapping
 * this with one hand in a kitchen.
 */
function buildMenuButtons(products: OwnerMenuProduct[]): InlineKeyboardButton[][] {
  return products.map((product) => [
    {
      text: `${product.isAvailable ? "🚫 Mark sold out" : "✅ Put on sale"} — ${product.name}`,
      callback_data: encodeToggleProductCallback(product.id),
    },
  ]);
}
