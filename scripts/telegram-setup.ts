import "dotenv/config";
import {
  getMe,
  getUpdates,
  sendMessage,
  setWebhook,
  setMyCommands,
  deleteWebhook,
  getWebhookInfo,
  getBotToken,
  getAdminChatId,
  getWebhookSecret,
} from "@/lib/telegram";

/**
 * Telegram setup and diagnostics.
 *
 *   npx tsx scripts/telegram-setup.ts info
 *   npx tsx scripts/telegram-setup.ts chat-id
 *   npx tsx scripts/telegram-setup.ts test
 *   npx tsx scripts/telegram-setup.ts set-webhook https://your-tunnel.example/api/telegram/webhook
 *   npx tsx scripts/telegram-setup.ts delete-webhook
 */

function printConfig() {
  const token = getBotToken();
  console.log("TELEGRAM_BOT_TOKEN      :", token ? `set (${token.slice(0, 8)}…, ${token.length} chars)` : "MISSING");
  console.log("TELEGRAM_ADMIN_CHAT_ID  :", getAdminChatId() ?? "MISSING");
  console.log("TELEGRAM_WEBHOOK_SECRET :", getWebhookSecret() ? "set" : "MISSING");
}

async function cmdInfo() {
  printConfig();

  console.log("\n--- getMe ---");
  const me = await getMe();
  if (!me.ok) { console.log("FAILED:", me.error); return; }
  console.log(`bot: @${me.result.username} (${me.result.first_name}, id ${me.result.id})`);

  console.log("\n--- getWebhookInfo ---");
  const info = await getWebhookInfo();
  if (!info.ok) { console.log("FAILED:", info.error); return; }
  console.log("url                  :", info.result.url || "(none — not receiving updates)");
  console.log("pending updates      :", info.result.pending_update_count);
  if (info.result.last_error_message) {
    console.log("LAST ERROR           :", info.result.last_error_message);
    console.log("  at                 :", info.result.last_error_date ? new Date(info.result.last_error_date * 1000).toISOString() : "?");
    console.log("  -> Telegram could not reach your webhook. Check the tunnel is up");
    console.log("     and that the URL ends in /api/telegram/webhook");
  }
}

/**
 * getUpdates only works while NO webhook is set — Telegram delivers an
 * update once, by one method or the other. If a webhook is configured this
 * returns an empty list, which looks like "she never messaged me".
 */
async function cmdChatId() {
  const info = await getWebhookInfo();
  if (info.ok && info.result.url) {
    console.log("A webhook is currently set:", info.result.url);
    console.log("getUpdates returns nothing while a webhook is active — Telegram");
    console.log("delivers each update by ONE route only.");
    console.log("\nRun 'delete-webhook' first, then message the bot, then retry this.");
    return;
  }

  const updates = await getUpdates();
  if (!updates.ok) { console.log("FAILED:", updates.error); return; }
  if (updates.result.length === 0) {
    console.log("No updates. Open Telegram, find your bot, and send it any message");
    console.log("(e.g. /start), then run this again.");
    return;
  }

  console.log("Chats that have messaged this bot:\n");
  const seen = new Set<number>();
  for (const update of updates.result) {
    const chat = update.message?.chat;
    if (!chat || seen.has(chat.id)) continue;
    seen.add(chat.id);
    const who = chat.username ? `@${chat.username}` : (chat.first_name ?? "(no name)");
    console.log(`  chat id ${chat.id}   ${chat.type}   ${who}`);
  }
  console.log("\nPut the id in .env as TELEGRAM_ADMIN_CHAT_ID. Only that chat's");
  console.log("button presses will be accepted by the webhook.");
}

async function cmdTest() {
  printConfig();
  console.log("\n--- sending a test message ---");
  const result = await sendMessage({
    text:
      "<b>Mama F Empanada</b>\nTest message — the bot can reach this chat.\n\n" +
      "<i>Sent by scripts/telegram-setup.ts</i>",
  });
  console.log(result.ok ? `sent (message_id ${result.result.message_id})` : `FAILED: ${result.error}`);
  if (!result.ok && result.error.includes("chat not found")) {
    console.log("\n'chat not found' usually means the chat id is wrong, or you have");
    console.log("never sent the bot a message — a bot cannot start a conversation.");
  }
}

async function cmdSetWebhook(url?: string) {
  if (!url) {
    console.log("Usage: npx tsx scripts/telegram-setup.ts set-webhook https://host/api/telegram/webhook");
    process.exit(1);
  }
  if (!url.startsWith("https://")) {
    console.log("Telegram requires HTTPS. A plain http:// or localhost URL is rejected.");
    process.exit(1);
  }
  const secret = getWebhookSecret();
  if (!secret) {
    console.log("WARNING: TELEGRAM_WEBHOOK_SECRET is not set.");
    console.log("Without it the webhook route cannot tell a real Telegram request from");
    console.log("anyone who guesses the URL, and will reject every update. Set it first.");
    process.exit(1);
  }
  const result = await setWebhook({ url, secretToken: secret });
  console.log(result.ok ? `webhook set to ${url}` : `FAILED: ${result.error}`);
}

/**
 * The command list Telegram shows in the bot's menu button.
 *
 * Worth doing because the person using this is not a developer: a command
 * she has to remember and type exactly is a command that does not get
 * used.
 */
async function cmdSetCommands() {
  const result = await setMyCommands([
    { command: "menu", description: "See your items and mark them sold out" },
    { command: "help", description: "What this bot can do" },
  ]);
  console.log(result.ok ? "command list registered" : `FAILED: ${result.error}`);
}

async function main() {
  const command = process.argv[2];
  switch (command) {
    case "info": return cmdInfo();
    case "chat-id": return cmdChatId();
    case "test": return cmdTest();
    case "set-webhook": return cmdSetWebhook(process.argv[3]);
    case "set-commands": return cmdSetCommands();
    case "delete-webhook": {
      const r = await deleteWebhook();
      console.log(r.ok ? "webhook deleted (getUpdates will work again)" : `FAILED: ${r.error}`);
      return;
    }
    default:
      console.log("Commands: info | chat-id | test | set-webhook <https-url> | set-commands | delete-webhook");
      console.log("");
      printConfig();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
