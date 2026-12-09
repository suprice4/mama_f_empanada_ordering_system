# Order tracking — manual test

`scripts/verify-track-order.ts` covers the data and the display rules (59
assertions): every status has customer wording, each kind of order gets the
right timeline, and the public shape carries no PII. The server-rendered
states were checked with curl — a bad number, an unknown number, a cancelled
order and a live one all render correctly without JavaScript.

What is left for a browser: the form, the "Check again" button, and whether
the timeline reads clearly to someone who is not me.

```
npm run dev
```

Read-only. Tracking never writes, so nothing here needs cleanup and it is
safe to run against production.

## 1. The form

| | Do | Expect |
| --- | --- | --- |
| 1.1 | Open `/track-order` | The heading, the form, no order. No error message |
| 1.2 | Submit `MFE-000007` | The order appears with its timeline |
| 1.3 | Check the URL | It became `/track-order?orderNumber=MFE-000007`, so the page can be bookmarked |
| 1.4 | Press the browser back button once | Back to wherever you came from — **not** through each lookup you tried. The URL is replaced, not pushed |
| 1.5 | Submit `mfe-000007` in lowercase | Works. The schema uppercases before the request |
| 1.6 | Submit `  MFE-000007  ` with spaces | Works |
| 1.7 | Submit `72` | "That does not look like an order number…" and **no network request** in devtools — it is refused before one goes out |
| 1.8 | Submit `MFE-999999` | "We have no order MFE-999999. Please check the number on your receipt." |

## 2. Arriving from a link — the reason this page exists

| | Do | Expect |
| --- | --- | --- |
| 2.1 | Place an order, then click **Track this order** on the confirmation | The order's status, already loaded. No spinner |
| 2.2 | View source (Ctrl+U, not the inspector) | The status and items are **in the HTML**. The server did the lookup |
| 2.3 | Disable JavaScript entirely and reload that URL | The order still renders. Only the form and "Check again" stop working |
| 2.4 | Click **Track this order** on the GCash payment screen | Same |

## 3. The timeline

| | Do | Expect |
| --- | --- | --- |
| 3.1 | Track a **COD pickup** order | Steps: Order received → Confirmed → Being made → Ready for pickup → Completed. **No** "Checking your payment" |
| 3.2 | Track a **GCash** order | "Checking your payment" appears as the second step |
| 3.3 | Track a **delivery** order | "Out for delivery" instead of "Ready for pickup" |
| 3.4 | Look at the current step | Filled dot with a ring, bold text. Earlier steps plain, later steps grey |
| 3.5 | Move the order on in Telegram, press **Check again** | The dot advances |
| 3.6 | Track `MFE-000061` (cancelled) | Red card, "This order was cancelled", and **no timeline at all** — cancelled is not a point on the line |
| 3.7 | Read the wording as a customer would | "Checking your payment", not "Awaiting payment verification". Say so if any of it still reads like admin language |

## 4. GCash rejection

| | Do | Expect |
| --- | --- | --- |
| 4.1 | Have Mama F reject a GCash payment, then track the order | A second red card: "Your payment needs attention", pointing back to the payment link |
| 4.2 | Note what it does *not* do | It does not show the rejection reason or a form. Those need the order's UUID, which tracking does not have and must not — see Known |

## 5. Privacy — this route is enumerable

| | Do | Expect |
| --- | --- | --- |
| 5.1 | `curl http://localhost:3000/api/orders/track/MFE-000007` | No `customerName`, `customerPhone` or `deliveryAddress` |
| 5.2 | View source on a tracked delivery order | The delivery address is **not** in the HTML, even though it is that customer's own order |
| 5.3 | Walk a few numbers: MFE-000001, 000002, 000003 | Each resolves. That is expected — the defence is that there is nothing worth reading, not that you cannot look |
| 5.4 | Request ~35 times in a minute | 429 with `Retry-After`. Shares the `trackOrder` bucket |

## Known

- **Tracking cannot offer the payment form.** Submitting a GCash reference
  needs the order's UUID, and tracking is keyed on the order number, which is
  sequential and walkable. Giving out the UUID here would hand anyone walking
  the numbers the ability to submit payment references against other people's
  orders. So a rejected customer is pointed back to their payment link
  instead. If losing that link turns out to be common, the fix is for Mama F
  to resend it, not for this page to reveal the id.
- "Check again" is a button, not polling. The status only changes when she
  presses something in Telegram.
- `estimatedReadyAt` is in the shape but not shown — nothing sets it yet.
