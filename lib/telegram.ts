/**
 * Minimal Telegram Bot API client.
 *
 * Deliberately not a dependency: we need three methods, and the Bot API is
 * plain HTTP JSON. Fewer packages to keep current.
 *
 * NOTHING here throws. A notification is a side channel — if Telegram is
 * down, slow, or misconfigured, the customer's order must still succeed.
 * Every call returns a result object and logs server-side instead.
 */

const TELEGRAM_API = "https://api.telegram.org";

/** Telegram hard-caps callback_data at 64 BYTES. See buildCallbackData. */
export const CALLBACK_DATA_MAX_BYTES = 64;

/** A hung request must not hold a serverless function open. */
const REQUEST_TIMEOUT_MS = 10_000;

export type TelegramResult<T = unknown> =
  | { ok: true; result: T }
  | { ok: false; error: string };

export function getBotToken(): string | null {
  return process.env.TELEGRAM_BOT_TOKEN?.trim() || null;
}

export function getAdminChatId(): string | null {
  return process.env.TELEGRAM_ADMIN_CHAT_ID?.trim() || null;
}

export function getWebhookSecret(): string | null {
  return process.env.TELEGRAM_WEBHOOK_SECRET?.trim() || null;
}

/**
 * Whether notifications can be sent at all. Lets the order route skip the
 * whole notification step in dev and in test scripts without special
 * cases, rather than logging a failure per order.
 */
export function isTelegramConfigured(): boolean {
  return Boolean(getBotToken() && getAdminChatId());
}

async function callTelegram<T>(
  method: string,
  body: Record<string, unknown>,
): Promise<TelegramResult<T>> {
  const token = getBotToken();
  if (!token) {
    return { ok: false, error: "TELEGRAM_BOT_TOKEN is not set" };
  }

  try {
    const response = await fetch(`${TELEGRAM_API}/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    const payload = (await response.json()) as {
      ok: boolean;
      result?: T;
      description?: string;
      error_code?: number;
    };

    if (!response.ok || !payload.ok) {
      // Telegram's own description is far more useful than the status code
      // ("chat not found", "message is not modified", ...).
      const error = `${method} failed: ${payload.error_code ?? response.status} ${payload.description ?? response.statusText}`;
      console.error("Telegram", error);
      return { ok: false, error };
    }

    return { ok: true, result: payload.result as T };
  } catch (error) {
    // Network failure, DNS, timeout. Never rethrown: see the file header.
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Telegram ${method} threw:`, message);
    return { ok: false, error: message };
  }
}

/**
 * Escapes text for parse_mode: "HTML".
 *
 * Mandatory for anything a customer typed. A name like
 * `Ana <script>` or an address containing `&` would otherwise make
 * Telegram reject the whole message as malformed HTML — meaning one odd
 * character in a customer's name silently loses the order notification.
 */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export type InlineKeyboardButton = {
  text: string;
  callback_data: string;
};

export async function sendMessage(options: {
  text: string;
  chatId?: string;
  buttons?: InlineKeyboardButton[][];
}): Promise<TelegramResult<{ message_id: number }>> {
  const chatId = options.chatId ?? getAdminChatId();
  if (!chatId) {
    return { ok: false, error: "TELEGRAM_ADMIN_CHAT_ID is not set" };
  }

  return callTelegram<{ message_id: number }>("sendMessage", {
    chat_id: chatId,
    text: options.text,
    parse_mode: "HTML",
    // Link previews on an order notification are pure noise.
    link_preview_options: { is_disabled: true },
    ...(options.buttons
      ? { reply_markup: { inline_keyboard: options.buttons } }
      : {}),
  });
}

/**
 * Acknowledges a button press.
 *
 * Telegram shows a spinner on the button until this is called, so it must
 * happen on EVERY callback — including failures, where the text is how the
 * admin finds out what went wrong.
 */
export async function answerCallbackQuery(options: {
  callbackQueryId: string;
  text?: string;
  showAlert?: boolean;
}): Promise<TelegramResult> {
  return callTelegram("answerCallbackQuery", {
    callback_query_id: options.callbackQueryId,
    ...(options.text ? { text: options.text.slice(0, 200) } : {}),
    ...(options.showAlert ? { show_alert: true } : {}),
  });
}

/**
 * Rewrites a message in place after an action, so the buttons reflect the
 * new state instead of offering a move that is no longer legal.
 */
export async function editMessage(options: {
  chatId: string | number;
  messageId: number;
  text: string;
  buttons?: InlineKeyboardButton[][];
}): Promise<TelegramResult> {
  return callTelegram("editMessageText", {
    chat_id: options.chatId,
    message_id: options.messageId,
    text: options.text,
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    reply_markup: { inline_keyboard: options.buttons ?? [] },
  });
}

export async function setWebhook(options: {
  url: string;
  secretToken?: string;
}): Promise<TelegramResult> {
  return callTelegram("setWebhook", {
    url: options.url,
    ...(options.secretToken ? { secret_token: options.secretToken } : {}),
    // We only handle these two; anything else is wasted traffic.
    allowed_updates: ["message", "callback_query"],
    drop_pending_updates: true,
  });
}

/**
 * Registers the bot's command list, so /menu appears in Telegram's own
 * command button instead of being something she has to remember and type
 * correctly. Run once per bot; it is not per-message.
 */
export async function setMyCommands(
  commands: { command: string; description: string }[],
): Promise<TelegramResult> {
  return callTelegram("setMyCommands", { commands });
}

export async function deleteWebhook(): Promise<TelegramResult> {
  return callTelegram("deleteWebhook", { drop_pending_updates: true });
}

export async function getWebhookInfo(): Promise<
  TelegramResult<{
    url: string;
    has_custom_certificate: boolean;
    pending_update_count: number;
    last_error_date?: number;
    last_error_message?: string;
  }>
> {
  return callTelegram("getWebhookInfo", {});
}

export async function getMe(): Promise<
  TelegramResult<{ id: number; username: string; first_name: string }>
> {
  return callTelegram("getMe", {});
}

export async function getUpdates(): Promise<
  TelegramResult<
    {
      update_id: number;
      message?: { chat: { id: number; type: string; username?: string; first_name?: string }; text?: string };
    }[]
  >
> {
  return callTelegram("getUpdates", {});
}
