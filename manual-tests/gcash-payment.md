# GCash payment screen — manual test

`scripts/verify-gcash-page.ts` drives submit → reject → resubmit → verify
against the real service (28 assertions) and checks that the public shape
carries no customer PII. What it cannot reach is the screen itself: the QR,
the typing, and what the page looks like at each stage. That is this doc.

```
npm run dev
```

**Every order here is a real row in the production database, and placing one
sends a real Telegram message to Mama F** — both environments share one
Supabase project. Warn her, or use a second bot token locally. Cancel the
orders afterwards and sweep them with `scripts/cleanup-test-data.ts`.

## 0. Configuration

The screen reads three optional env vars. Test both states.

| | Do | Expect |
| --- | --- | --- |
| 0.1 | With `NEXT_PUBLIC_GCASH_NUMBER` unset, open the payment page | "The shop's GCash details are not set up yet. Please message us…" — and the reference form is still there, so a customer who paid by other means is not stuck |
| 0.2 | Set `NEXT_PUBLIC_GCASH_NUMBER` and `NEXT_PUBLIC_GCASH_NAME`, restart `npm run dev` | The number and name appear, with the amount to send |
| 0.3 | Put a QR image in `public/` and set `NEXT_PUBLIC_GCASH_QR_URL="/gcash-qr.png"` | The QR renders at a scannable size |
| 0.4 | Scan it with a real GCash app | It resolves to the right account. **Nobody has verified this yet** |

Restart the dev server after changing any of them — `NEXT_PUBLIC_` values are
inlined at build time, not read per request.

## 1. Getting there

| | Do | Expect |
| --- | --- | --- |
| 1.1 | Place a GCash order through `/checkout` | "Order placed", with a **Pay with GCash** button and a warning to keep the link |
| 1.2 | Click it | `/orders/<uuid>/payment`, showing the amount, the order summary and the time slot |
| 1.3 | Copy the URL, open it in a private window | The same page. The UUID is the only credential — there are no accounts |
| 1.4 | Open `/orders/<uuid>/payment` for a **COD** order | "Nothing to pay online", no form. Not an error page |
| 1.5 | Open `/orders/not-a-uuid/payment` | 404 |
| 1.6 | Open `/orders/00000000-0000-4000-8000-000000000000/payment` | 404 — a valid UUID for an order that does not exist is not distinguished from a malformed one |
| 1.7 | View source | The order summary and total are in the HTML, before any JavaScript |

## 2. Submitting a reference

| | Do | Expect |
| --- | --- | --- |
| 2.1 | Submit with the field blank | "at least 6 characters" |
| 2.2 | Submit `abc!@#` | The characters error — only letters, numbers and hyphens |
| 2.3 | Submit ` 0123456789012 ` with spaces | Accepted. The stored reference is trimmed and uppercased — the schema transforms, so what is sent is the parsed value, not what was typed |
| 2.4 | Watch the button | "Submitting…" while in flight |
| 2.5 | After it succeeds | The form is replaced by "Waiting for Mama F to confirm", showing the reference back |
| 2.6 | Check Prisma Studio | Order status `AWAITING_PAYMENT_VERIFICATION`, and a `PaymentAttempt` row |
| 2.7 | Submit the **same reference** on a second GCash order | "That payment reference is already being used for another order" |
| 2.8 | Reload the waiting page | Still waiting. The state is read from the server, not remembered in the browser |

## 3. Rejection — the path the whole screen exists for

| | Do | Expect |
| --- | --- | --- |
| 3.1 | In Telegram, press **Reject** on the order | The bot asks for / records a reason |
| 3.2 | Press **Check again** on the payment page | The red panel appears with **Mama F's actual reason**, not a generic message |
| 3.3 | Read it | "Your order is still here" — the order went back to PENDING, not cancelled |
| 3.4 | Submit a corrected reference | Accepted, back to waiting |
| 3.5 | Check the panel | The old rejection reason is gone — a stale reason beside a pending reference is confusing |
| 3.6 | Check `PaymentAttempt` in Studio | **Both** attempts are recorded. The history survives even though `Payment.referenceNumber` was overwritten |

## 4. Verification

| | Do | Expect |
| --- | --- | --- |
| 4.1 | In Telegram, press **Verify payment** | The order moves to CONFIRMED |
| 4.2 | Press **Check again** | "Payment confirmed… nothing more to do" |
| 4.3 | Confirm the form is gone | No way to submit another reference against a verified payment |

## 5. Privacy

| | Do | Expect |
| --- | --- | --- |
| 5.1 | `curl http://localhost:3000/api/orders/<uuid>/payment` | No `customerName`, `customerPhone` or `deliveryAddress` anywhere in the response |
| 5.2 | Check the page source and the Network tab | Same — the page never receives the customer's own name or phone, even though it is their order |
| 5.3 | Call it ~35 times in a minute | A 429 with `Retry-After`. It shares the `trackOrder` rate-limit bucket |

## Known

- **The POST to `/payment/reference` returns the whole order, PII included.**
  It is the customer's own data and the UUID is the capability, so nothing
  leaks to a third party — but it contradicts the allow-list discipline used
  everywhere else, and the component deliberately ignores the response and
  refetches the public shape instead. Worth narrowing in its own change.
- No screenshot upload. `proofImageUrl` exists in the schema and the API
  accepts a URL, but there is no storage wired up, so the screen says to
  message it instead. Supabase Storage is the obvious home.
- "Check again" is a button, not polling. A customer waiting has to press it.
  Fine for a shop where verification is a human reading Telegram.
