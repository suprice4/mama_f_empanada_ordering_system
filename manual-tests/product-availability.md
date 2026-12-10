# Product availability from Telegram — manual test

How my mother marks something sold out without me.

`isAvailable` existed from the start, but the only way to change it was
`PATCH /api/products/:id/availability` with an admin bearer token — my
laptop, in other words. So when she ran out of ham and cheese on a
Saturday, the website kept selling it. Telegram is already her admin
screen, so the switch now lives there.

- Command: `/menu` (or `/products`) in her chat with the bot
- Buttons: one per product, `pa:<uuid>` callback data (39 of the 64 bytes)
- Service: `productService.getOwnerMenu`, `productService.toggleAvailability`
- Message: `notificationService.sendProductMenu`, `refreshProductMenu`
- Webhook: `app/api/telegram/webhook/route.ts`

## Automated first

```
npx tsx scripts/verify-product-toggle.ts
npx tsx scripts/verify-telegram-callback.ts
npx tsx scripts/verify-telegram-webhook.ts
```

13 + the two existing suites. They cover the toggle, the owner-vs-customer
menu split, the refusals, and the callback encoding. What they cannot cover
is a button, so the steps below are the real test.

## Setup, once per bot

```
npx tsx scripts/telegram-setup.ts set-commands
```

This registers `/menu` and `/help` in Telegram's own command button, so she
does not have to remember or spell them. Then make sure the webhook points
at the deployment you are testing:

```
npx tsx scripts/telegram-setup.ts info
```

A localhost URL cannot receive updates — Telegram requires a public HTTPS
URL. To test locally, tunnel it (`ngrok http 3000`) and `set-webhook` to the
tunnel, or test against the Vercel deployment.

## 1. /menu shows the items

Send `/menu` in her chat. Expect one message:

```
🧾 Menu

✅ Chicken Empanada — ₱450.00 (on sale)
✅ Ham & Cheese — ₱450.00 (on sale)

Everything is on sale.
Tap an item to switch it on or off.
```

With a button per product underneath. Archived products must NOT appear.

## 2. Mark one sold out

Tap **🚫 Mark sold out — Ham & Cheese**.

- A toast appears: `🚫 Ham & Cheese is now sold out`
- The same message rewrites itself: `🚫 Ham & Cheese — ₱450.00 (sold out)`,
  and its button flips to **✅ Put on sale**
- It says `1 item(s) hidden from the website right now.`

The message is edited in place, not re-sent. That is deliberate: she is
looking at it, and a Telegram edit sends no notification — right here,
wrong for a new order.

## 3. The website agrees

Reload `http://localhost:3000/menu` (or the deployed site). Ham & Cheese
must be gone. Then:

```
curl -s http://localhost:3000/api/products | grep -c "Ham"
```

The public product list must not include it.

Try the direct link `/menu` -> it is simply not listed. There is no "sold
out" badge; an unavailable product is hidden entirely, which is the
pre-existing behaviour of `findMenuProducts`.

## 4. Put it back

Tap **✅ Put on sale — Ham & Cheese**. Toast: `✅ Ham & Cheese is on sale
again`. Reload the menu page; it is back.

## 5. A stale button still works

Scroll up to an OLD `/menu` message from before and tap one of its buttons.
It must work on the product's *current* state, not re-apply what the
message showed. This is why the callback encodes a toggle and not "set
available" — a stale button carrying yesterday's intent would be a bug
nobody would ever notice.

The old message rewrites itself to the current state when you tap it.

## 6. A stranger gets nothing

If you have a second Telegram account, find the bot and send `/menu`. There
must be **no reply at all**, and a `Telegram message from unauthorized
chat` line in the server log. No reply on purpose: answering would confirm
the bot is live and advertise what it can do.

## 7. Anything else she types

Send `hello`. Expect the help text rather than silence — a bot that ignores
her looks broken.

## Known gaps

- She can toggle availability, but not change a price, add a product, or
  edit a description. Those still need me.
- An unavailable product vanishes from the menu rather than showing as
  "sold out". A badge would advertise what she sells even when she is out;
  worth considering, but it is a customer-facing design choice, not part of
  this.
- No audit trail of who toggled what. The only person with access is her,
  so there is nothing to disambiguate yet.
