# Telegram bot — manual tests

The bot is my mother's admin screen. It announces each new order and is where
she verifies or rejects GCash payments and moves an order through its statuses.

There is one route, `POST /api/telegram/webhook`, and it is the only route in
the app not behind `requireAdmin` — Telegram's servers call it and carry no
Supabase session. It authenticates on two independent things instead:

1. the `X-Telegram-Bot-Api-Secret-Token` header (a shared secret), and
2. the chat the press came from, which must be `TELEGRAM_ADMIN_CHAT_ID`.

**Status codes mean something different here.** Telegram retries any non-2xx
response, redelivering the same button press again and again. So once an
update is authenticated it always gets a 200, even when the business rule
refuses it; the refusal is reported in the Telegram toast instead. 401 is
reserved for traffic that failed the secret check — that is not Telegram, so
we owe it no retry.

> Windows note: `cmd.exe` treats `<` and `>` as redirection. Placeholders below
> are written `ORDER_ID_HERE`, never `<ORDER_ID>`. Replace the whole word.

## Setup

```
npm run dev
```

Required in `.env`:

| Variable | What it is |
| --- | --- |
| `TELEGRAM_BOT_TOKEN` | from @BotFather |
| `TELEGRAM_ADMIN_CHAT_ID` | the chat that is allowed to press buttons |
| `TELEGRAM_WEBHOOK_SECRET` | any long random string you invent |

Check the bot and find your chat id (send the bot a message first, so there is
an update for it to read):

```
npx tsx scripts/telegram-setup.ts info
npx tsx scripts/telegram-setup.ts chat-id
npx tsx scripts/telegram-setup.ts test
```

## Automated checks

These three cover the feature without needing Telegram to reach your machine.
Run all three before saying the bot works.

```
npx tsx scripts/verify-telegram-callback.ts
npx tsx scripts/verify-telegram-notification.ts
npx tsx scripts/verify-telegram-webhook.ts
```

- `verify-telegram-callback` — the `callback_data` encoding. Every payload must
  fit Telegram's **64-byte** cap, junk must decode to `null` (never throw), and
  buttons from an older deploy must still decode.
- `verify-telegram-notification` — the message text and the buttons, dry-run
  against real orders. Add `--send` to deliver one real message to your chat.
- `verify-telegram-webhook` — POSTs faked-but-realistic Telegram updates at the
  running dev server, including the real verify / reject / status paths.

> Do not pipe a verification script through `head`. The pipe closes early,
> kills the script before its cleanup runs, and the next run then collides with
> the leftovers and looks like a regression. Redirect to a file instead.

---

## 1. A new order announces itself

Place an order through `POST /api/orders` (see `order-api.md`). Within a second
or two a message should arrive in your Telegram chat with the order number,
customer, items, total, time slot in Manila time, and a row of buttons.

- **Expect:** the order's own 201 response is never delayed or failed by
  Telegram. The notification runs in `after()`, so a dead bot or a missing
  token costs the customer nothing — it only logs.
- If nothing arrives, run `npx tsx scripts/telegram-setup.ts test`. If that
  works and the order did not, the dev server was started before the
  `TELEGRAM_*` variables were added to `.env`; restart it.

## 2. The buttons only ever offer legal moves

The keyboard is built from `allowedNextStatuses`, so the bot cannot offer a
move the service would reject.

- A **PICKUP** order offers "Ready for pickup", never "Out for delivery".
- A **DELIVERY** order offers the opposite.
- A **GCASH** order at `AWAITING_PAYMENT_VERIFICATION` offers "✅ Verify
  payment" on its own row, then "❌ Not found" and "❌ Wrong amount".
- No button ever offers `PENDING` or `AWAITING_PAYMENT_VERIFICATION`: those are
  customer-driven, not hers.
- "Cancel order" sits on its own row, away from the rest.

## 3. The secret header is the door

```
curl -i -X POST http://localhost:3000/api/telegram/webhook -H "Content-Type: application/json" -d "{\"update_id\":1,\"message\":{\"text\":\"hi\"}}"
```

- **Expect 401.** No secret header, so this is not Telegram.

```
curl -i -X POST http://localhost:3000/api/telegram/webhook -H "Content-Type: application/json" -H "X-Telegram-Bot-Api-Secret-Token: wrong-secret" -d "{\"update_id\":1,\"message\":{\"text\":\"hi\"}}"
```

- **Expect 401.** The compare is constant-time, so the secret cannot be guessed
  a character at a time.

With the right secret:

```
curl -i -X POST http://localhost:3000/api/telegram/webhook -H "Content-Type: application/json" -H "X-Telegram-Bot-Api-Secret-Token: YOUR_SECRET_HERE" -d "{\"update_id\":1,\"message\":{\"text\":\"hi\"}}"
```

- **Expect 200** `{"ok":true,"detail":"ignored: not a callback query"}`. The bot
  is not a chat interface; plain messages are acknowledged and dropped.

## 4. A press from another chat changes nothing

Replace the `chat.id` with a number that is not your `TELEGRAM_ADMIN_CHAT_ID`.

- **Expect 200** `"ignored: chat not allowlisted"`, nothing changed in the
  database, and a warning in the server log. A hit here in production means the
  secret or a forwarded message has leaked.

## 5. A stale button is polite, not a 500

Send `"data":"totally-made-up"`.

- **Expect 200** `"ignored: undecodable callback data"` and a toast telling her
  to ask for a fresh order message. `decodeCallbackData` returns `null` instead
  of throwing for exactly this reason — a 500 would make Telegram retry the bad
  press forever.

## 6. Verifying a GCash payment

Get an order to `AWAITING_PAYMENT_VERIFICATION` (submit a reference, see
`payment-api.md`), then press **✅ Verify payment**.

- **Expect:** toast "Payment verified, order confirmed"; the order becomes
  `CONFIRMED`; the `PaymentAttempt` is marked `VERIFIED`; the message rewrites
  itself so the buttons now show the next legal moves.

## 7. Rejecting a GCash payment, with a reason

Press **❌ Not found** or **❌ Wrong amount**.

- **Expect:** the order goes back to `PENDING` so the customer can resubmit — a
  mistyped reference should not cancel someone's order.
- `Payment.referenceNumber` is cleared, which frees the number from the unique
  index so its rightful owner can still claim it. The history survives on
  `PaymentAttempt`.
- The canned reason is stored on the rejected attempt. Reason codes are a
  **wire format**: a button sitting in Telegram from last week still decodes, so
  never repurpose a code.

## 8. An illegal move is refused but still answered

Press a button for a move the service forbids — easiest by replaying an old
message after the status has already moved on.

- **Expect 200** `"handled: action refused"`, a `show_alert` popup with the
  service's own message, and **no change** in the database.
- This is the case that matters most: a 500 here would have Telegram
  redelivering the same press in a loop.

## 9. Double-tapping is safe

Press the same button twice quickly.

- **Expect:** the first press acts, the second is refused by the transition
  guard with an alert. The order moves once.

## 10. The toast fires before the message is rewritten

Watch the button after a press.

- **Expect:** the spinner on the button clears immediately, then the message
  text updates a moment later. `answerCallbackQuery` is deliberately awaited
  first — Telegram expires the callback after a few seconds, so it must not
  wait on a second API round trip.
- If the rewrite fails, the action still happened. It is logged, not surfaced.

---

## Going live (needs a public URL)

Telegram cannot reach `localhost`. To press real buttons against a local
server, expose it first (for example `cloudflared tunnel --url
http://localhost:3000`), then register the webhook:

```
npx tsx scripts/telegram-setup.ts set-webhook https://YOUR_PUBLIC_HOST_HERE/api/telegram/webhook
npx tsx scripts/telegram-setup.ts info
```

`set-webhook` sends `TELEGRAM_WEBHOOK_SECRET` along, so Telegram starts
including the header. Confirm `info` shows the URL and
`has_custom_certificate: false`, with no `last_error_message`.

To stop:

```
npx tsx scripts/telegram-setup.ts delete-webhook
```

- **Note:** a bot can have either a webhook or `getUpdates`, never both.
  `scripts/telegram-setup.ts chat-id` uses `getUpdates`, so it stops working
  while a webhook is registered. Delete the webhook first.
