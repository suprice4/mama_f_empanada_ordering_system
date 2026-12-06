import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";

import {
  answerCallbackQuery,
  getAdminChatId,
  getWebhookSecret,
  isTelegramConfigured,
} from "@/lib/telegram";
import { decodeCallbackData, STATUS_BUTTON_LABEL } from "@/lib/telegram-callback";
import { notificationService } from "@/services/notification.service";
import { orderService } from "@/services/order.service";
import { paymentService } from "@/services/payment.service";

/**
 * Telegram's webhook.
 *
 * This is the one route in the app that is deliberately NOT behind
 * `requireAdmin`. Telegram's servers call it, and they carry no Supabase
 * session. It authenticates on two things instead:
 *
 *   1. the `X-Telegram-Bot-Api-Secret-Token` header, a shared secret we
 *      handed to Telegram when registering the webhook, so only Telegram
 *      (or someone who knows the secret) gets past the door; and
 *   2. the chat the update came from, which must be
 *      `TELEGRAM_ADMIN_CHAT_ID`, so a stranger who finds the bot and
 *      presses a forwarded button still changes nothing.
 *
 * Status codes here mean something different from the rest of the API.
 * Telegram **retries any non-2xx response**, redelivering the same update
 * again and again. So once an update is authenticated it always gets a 200,
 * even when the business rule refuses it; the refusal is reported to my
 * mother through `answerCallbackQuery` (the little toast in Telegram)
 * instead. A 401 is reserved for traffic that failed the secret check,
 * which is not Telegram and so is nobody we owe a retry.
 */

/** Constant-time compare so the secret can't be guessed a character at a time. */
function secretMatches(provided: string | null, expected: string): boolean {
  if (!provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  // timingSafeEqual throws on a length mismatch, so compare lengths first.
  // Length is not the secret, so leaking it is fine.
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

type CallbackQuery = {
  id: string;
  data?: string;
  message?: { message_id?: number; chat?: { id?: number | string } };
};

/** 200 with a body Telegram ignores; it only cares about the status. */
function ack(detail: string) {
  return NextResponse.json({ ok: true, detail });
}

export async function POST(request: NextRequest) {
  const expectedSecret = getWebhookSecret();
  if (!expectedSecret || !isTelegramConfigured()) {
    // Fail closed: with no secret configured we cannot tell Telegram from
    // anyone else, so we accept nothing at all.
    console.error("Telegram webhook called but TELEGRAM_* env is incomplete");
    return NextResponse.json(
      { success: false, error: { message: "Not found", code: "NOT_FOUND" } },
      { status: 404 },
    );
  }

  const provided = request.headers.get("x-telegram-bot-api-secret-token");
  if (!secretMatches(provided, expectedSecret)) {
    return NextResponse.json(
      { success: false, error: { message: "Unauthorized", code: "UNAUTHORIZED" } },
      { status: 401 },
    );
  }

  let update: { callback_query?: CallbackQuery };
  try {
    update = await request.json();
  } catch {
    // Malformed JSON is not worth a retry.
    return ack("ignored: body was not JSON");
  }

  const query = update.callback_query;
  if (!query?.id) {
    // Plain messages, edits, joins and so on. The bot is not a chat
    // interface, so there is nothing to do but acknowledge them.
    return ack("ignored: not a callback query");
  }

  const adminChatId = getAdminChatId();
  const fromChatId = query.message?.chat?.id;
  if (String(fromChatId ?? "") !== String(adminChatId)) {
    // Someone else pressing a forwarded button. Tell them, change nothing,
    // and log it: a hit here means the secret or a message has leaked.
    console.warn(`Telegram callback from unauthorized chat ${fromChatId}`);
    await answerCallbackQuery({
      callbackQueryId: query.id,
      text: "This bot only takes orders from the shop owner.",
      showAlert: true,
    });
    return ack("ignored: chat not allowlisted");
  }

  const action = decodeCallbackData(query.data ?? "");
  if (!action) {
    // A button from an older deploy, or junk. Decoding returns null rather
    // than throwing precisely so this is a toast and not a 500 (which
    // Telegram would retry forever).
    await answerCallbackQuery({
      callbackQueryId: query.id,
      text: "That button is no longer valid. Ask for a fresh order message.",
    });
    return ack("ignored: undecodable callback data");
  }

  let toast: string;
  try {
    switch (action.kind) {
      case "verifyPayment": {
        await paymentService.verify(action.orderId);
        toast = "✅ Payment verified, order confirmed";
        break;
      }
      case "rejectPayment": {
        await paymentService.reject(action.orderId, {
          rejectionReason: action.reason,
        });
        toast = `❌ Payment rejected: ${action.reason}`;
        break;
      }
      case "status": {
        await orderService.updateOrderStatus(action.orderId, {
          status: action.status,
        });
        toast = `Order is now ${STATUS_BUTTON_LABEL[action.status]}`;
        break;
      }
    }
  } catch (error) {
    // Business refusals land here: an illegal transition, an order someone
    // already handled, a double tap. Report it in the toast and still
    // return 200 so Telegram does not redeliver the press.
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`Telegram action ${action.kind} refused: ${message}`);
    await answerCallbackQuery({
      callbackQueryId: query.id,
      text: `Could not do that: ${message}`,
      showAlert: true,
    });
    return ack("handled: action refused");
  }

  // Order of these two matters. The toast must fire first: Telegram leaves a
  // spinner on the button until the callback is answered, and it expires
  // after a few seconds, so it must not wait on a second API round trip.
  await answerCallbackQuery({ callbackQueryId: query.id, text: toast });

  const messageId = query.message?.message_id;
  if (messageId) {
    // Rewrite the message so the buttons match the new state. If this fails
    // the action still happened, so it is logged, not surfaced as an error.
    await notificationService.refreshOrderMessage({
      orderId: action.orderId,
      chatId: String(adminChatId),
      messageId,
      prefix: toast,
    });
  }

  return ack(`handled: ${action.kind}`);
}
