# Payment & Order Status — Manual Test Checklist

> **Windows note:** placeholders below are written `SLOT_ID_HERE`, not
> `<SLOT_ID>`, on purpose. In `cmd.exe` the `<` and `>` characters are
> redirection operators, so a bracketed placeholder fails with
> "The system cannot find the file specified" before curl ever runs.
> Replace each `*_HERE` with a real value.


> **Admin token:** every request below carrying an
> `Authorization: Bearer ADMIN_TOKEN_HERE` header needs a real token. Get one
> with `npx tsx scripts/admin-login.ts you@example.com "your-password"` and
> paste it in. Requests shown *without* that header are public on purpose —
> placing an order, tracking one, and submitting a GCash reference are all
> things a customer does with no account. See `auth-api.md`.

Prerequisites:
- Dev server running: `npm run dev`
- **Restart the dev server after any `prisma generate`.** A server started
  before the client was regenerated holds the stale one and every payment
  route 500s with `Unknown field ... for include statement`. The error only
  appears in the dev-server terminal; the client just sees `INTERNAL_ERROR`.
- Supabase project awake (free tier auto-pauses)
- A future, available time slot and an available product
- Replace `ORDER_ID_HERE` and `SLOT_ID_HERE` / `PRODUCT_ID_HERE` as you go

Order ids are UUIDs (internal). `MFE-000123` is the customer-facing number
and is only used by the public tracking route.

---

## The flow being tested

```
PENDING ──(COD)───────────────────────────────> CONFIRMED
   │
   └─(GCASH: POST payment/reference)──> AWAITING_PAYMENT_VERIFICATION
                                             │
                      PATCH payment/verify ──┼──> CONFIRMED
                                             │
                      PATCH payment/reject ──┴──> PENDING  (resubmit)

CONFIRMED -> PREPARING -> READY_FOR_PICKUP (PICKUP)   -> COMPLETED
                       -> OUT_FOR_DELIVERY (DELIVERY) -> COMPLETED
any non-final status -> CANCELLED
```

Rejection returns the order to PENDING rather than cancelling it, because a
mistyped reference is far more common than a fraudulent one. An order that
genuinely must die is cancelled explicitly.

---

## 1. Every order gets a Payment row (expect 201)

```bash
curl -X POST http://localhost:3000/api/orders -H "Content-Type: application/json" -d "{\"customerName\":\"Payment Test\",\"customerPhone\":\"09170000002\",\"orderType\":\"PICKUP\",\"timeSlotId\":\"SLOT_ID_HERE\",\"paymentMethod\":\"GCASH\",\"items\":[{\"productId\":\"PRODUCT_ID_HERE\",\"quantity\":2}]}"
```

**Expected:** `201`, `status: "PENDING"`. Then confirm the payment exists:

```bash
curl -s http://localhost:3000/api/orders/ORDER_ID_HERE -H "Authorization: Bearer ADMIN_TOKEN_HERE" | jq ".data.payment"
```

**Expected:** a payment with `method: "GCASH"`, `status: "PENDING"`,
`referenceNumber: null`, and `amount` equal to the order's `totalAmount` —
as a **number**, not a Decimal object.

Created in the same transaction as the order, so an order can never exist
without one. A COD order gets one too; it simply stays PENDING until
collection.

---

## 2. Allowed next statuses (expect 200)

```bash
curl -s http://localhost:3000/api/orders/ORDER_ID_HERE/status -H "Authorization: Bearer ADMIN_TOKEN_HERE" | jq
```

**Expected** for a PENDING GCash order:
`["AWAITING_PAYMENT_VERIFICATION", "CANCELLED"]`.

For a PENDING **COD** order: `["CONFIRMED", "CANCELLED"]` — COD is never
offered payment verification, because there is nothing to verify.

Task 4's Telegram buttons are built from this, so the bot cannot offer a
move the PATCH would reject.

---

## 3. GCash cannot skip verification (expect 400)

```bash
curl -s -w "\n[%{http_code}]\n" -X PATCH http://localhost:3000/api/orders/ORDER_ID_HERE/status -H "Content-Type: application/json" -d "{\"status\":\"CONFIRMED\"}"
```

**Expected:** `400`,
`A GCASH order must be verified before it can be confirmed; submit a payment reference first`

This is the rule that stops an order being confirmed with nobody having
checked the money arrived.

---

## 4. Submit a reference — validation (expect 400)

```bash
curl -s -w "\n[%{http_code}]\n" -X POST http://localhost:3000/api/orders/ORDER_ID_HERE/payment/reference -H "Content-Type: application/json" -d "{\"referenceNumber\":\"abc 123\"}"
curl -s -w "\n[%{http_code}]\n" -X POST http://localhost:3000/api/orders/ORDER_ID_HERE/payment/reference -H "Content-Type: application/json" -d "{\"referenceNumber\":\"123\"}"
curl -s -w "\n[%{http_code}]\n" -X POST http://localhost:3000/api/orders/ORDER_ID_HERE/payment/reference -H "Content-Type: application/json" -d "{\"referenceNumber\":\"1234567890123\",\"proofImageUrl\":\"not-a-url\"}"
```

**Expected:** `400` each — only letters/numbers/hyphens; at least 6
characters; `proofImageUrl` must be a valid URL.

---

## 5. Submit a reference — success (expect 200)

```bash
curl -X POST http://localhost:3000/api/orders/ORDER_ID_HERE/payment/reference -H "Content-Type: application/json" -d "{\"referenceNumber\":\"9988776655443\",\"proofImageUrl\":\"https://example.com/proof.png\"}"
```

**Expected:** `200`, `status: "AWAITING_PAYMENT_VERIFICATION"`,
`paymentStatus: "PENDING"`, and `payment.referenceNumber: "9988776655443"`.

Lowercase input is uppercased, so `abc123` and `ABC123` cannot both claim
the same payment past the unique constraint.

---

## 6. One reference cannot cover two orders (expect 409)

Create a second GCash order, then submit the **same** reference:

```bash
curl -s -w "\n[%{http_code}]\n" -X POST http://localhost:3000/api/orders/OTHER_ORDER_ID_HERE/payment/reference -H "Content-Type: application/json" -d "{\"referenceNumber\":\"9988776655443\"}"
```

**Expected:** `409`,
`That payment reference is already being used for another order`.

Backed by `@unique` on `Payment.referenceNumber`; the service pre-checks it
only so the message names the problem.

---

## 7. The customer cannot swap the number mid-review (expect 400)

With the order still AWAITING:

```bash
curl -s -w "\n[%{http_code}]\n" -X POST http://localhost:3000/api/orders/ORDER_ID_HERE/payment/reference -H "Content-Type: application/json" -d "{\"referenceNumber\":\"1111111111111\"}"
```

**Expected:** `400`, `Order is already AWAITING_PAYMENT_VERIFICATION`.

Resubmission is allowed only from PENDING, so the owner never reviews a
number that changed underneath her.

---

## 8. Reject — back to PENDING, reference freed (expect 200)

```bash
curl -X PATCH http://localhost:3000/api/orders/ORDER_ID_HERE/payment/reject -H "Authorization: Bearer ADMIN_TOKEN_HERE" -H "Content-Type: application/json" -d "{\"rejectionReason\":\"reference not found in GCash\"}"
```

**Expected:** `200`, `status: "PENDING"`, `paymentStatus: "REJECTED"`,
`payment.rejectionReason` set, and **`payment.referenceNumber: null`**.

Clearing the reference is deliberate: the number stays in the attempt
history, but releasing it from the unique index means a customer who
mistyped *someone else's* reference has not permanently locked that number
away from its rightful order. Prove it by now claiming it on the other
order from case 6 — it succeeds.

A reason is optional (`-d "{}"`, or no body at all, returns `200`), but
without one the customer has nothing to act on and will resubmit the same
wrong number.

---

## 9. Resubmit a corrected reference (expect 200)

```bash
curl -X POST http://localhost:3000/api/orders/ORDER_ID_HERE/payment/reference -H "Content-Type: application/json" -d "{\"referenceNumber\":\"3333333333333\"}"
```

**Expected:** `200`, back to `AWAITING_PAYMENT_VERIFICATION`, new reference
stored, and `payment.rejectionReason` back to `null` — a stale reason must
not sit next to a fresh pending reference.

The loop may repeat as many times as needed.

---

## 10. Verify (expect 200, then 409)

```bash
curl -X PATCH http://localhost:3000/api/orders/ORDER_ID_HERE/payment/verify -H "Authorization: Bearer ADMIN_TOKEN_HERE"
```

**Expected:** `200`, `status: "CONFIRMED"`, `paymentStatus: "VERIFIED"`.
No body required.

Run it again:

**Expected:** `409`, `This payment has already been verified` — a double
tap on the Telegram button is visible rather than a silent no-op.

---

## 11. COD orders are not part of this flow (expect 400)

On a COD order:

```bash
curl -s -w "\n[%{http_code}]\n" -X POST http://localhost:3000/api/orders/COD_ORDER_ID_HERE/payment/reference -H "Content-Type: application/json" -d "{\"referenceNumber\":\"1234567890123\"}"
curl -s -w "\n[%{http_code}]\n" -X PATCH http://localhost:3000/api/orders/COD_ORDER_ID_HERE/payment/verify
```

**Expected:** `400` for both — `Only GCASH orders take a payment reference`
and `Only GCASH payments need verification`.

---

## 12. Verify/reject before any reference exists (expect 400)

On a fresh GCash order:

```bash
curl -s -w "\n[%{http_code}]\n" -X PATCH http://localhost:3000/api/orders/FRESH_ORDER_ID_HERE/payment/verify
```

**Expected:** `400`,
`No payment reference has been submitted for this order yet`.

---

## 13. The audit trail (expect 200)

```bash
curl -s http://localhost:3000/api/orders/ORDER_ID_HERE/payment/attempts -H "Authorization: Bearer ADMIN_TOKEN_HERE" | jq
```

**Expected:** every reference tried, in order, with its outcome:

```
9988776655443  REJECTED  reference not found in GCash   reviewedAt set
3333333333333  VERIFIED                                 reviewedAt set
```

Note what is **absent**: the refused submissions from cases 6 and 7 wrote
no attempt row at all. Only real submissions are recorded.

This table exists because `Payment` holds just the current claim — a
resubmission overwrites it and a rejection clears it. The history is what a
payment dispute actually turns on.

---

## 14. Fulfilment transitions follow orderType

```bash
curl -X PATCH http://localhost:3000/api/orders/ORDER_ID_HERE/status -H "Authorization: Bearer ADMIN_TOKEN_HERE" -H "Content-Type: application/json" -d "{\"status\":\"PREPARING\"}"
curl -s -w "\n[%{http_code}]\n" -X PATCH http://localhost:3000/api/orders/ORDER_ID_HERE/status -H "Content-Type: application/json" -d "{\"status\":\"OUT_FOR_DELIVERY\"}"
curl -X PATCH http://localhost:3000/api/orders/ORDER_ID_HERE/status -H "Authorization: Bearer ADMIN_TOKEN_HERE" -H "Content-Type: application/json" -d "{\"status\":\"READY_FOR_PICKUP\"}"
curl -X PATCH http://localhost:3000/api/orders/ORDER_ID_HERE/status -H "Authorization: Bearer ADMIN_TOKEN_HERE" -H "Content-Type: application/json" -d "{\"status\":\"COMPLETED\"}"
```

**Expected** for a **PICKUP** order: `PREPARING` `200`, `OUT_FOR_DELIVERY`
`400` (`Only DELIVERY orders can go OUT_FOR_DELIVERY`), `READY_FOR_PICKUP`
`200`, `COMPLETED` `200`. A DELIVERY order is the mirror image.

---

## 15. Terminal statuses are final (expect 400)

```bash
curl -s -w "\n[%{http_code}]\n" -X PATCH http://localhost:3000/api/orders/COMPLETED_ORDER_ID_HERE/status -H "Content-Type: application/json" -d "{\"status\":\"PREPARING\"}"
```

**Expected:** `400`, `COMPLETED is a final status and cannot be changed`.
Same for `CANCELLED`. Re-opening an order would mean re-running capacity
and payment state, so it is a new order instead.

---

## 16. Cancellation (expect 200)

```bash
curl -X PATCH http://localhost:3000/api/orders/ORDER_ID_HERE/status -H "Authorization: Bearer ADMIN_TOKEN_HERE" -H "Content-Type: application/json" -d "{\"status\":\"CANCELLED\"}"
```

**Expected:** `200` from any non-final status. Orders are never deleted;
they become CANCELLED.

---

## 17. Bad input

```bash
curl -s -w "\n[%{http_code}]\n" -X PATCH http://localhost:3000/api/orders/ORDER_ID_HERE/status -H "Content-Type: application/json" -d "{\"status\":\"NONSENSE\"}"
curl -s -w "\n[%{http_code}]\n" -X PATCH http://localhost:3000/api/orders/not-a-uuid/status -H "Content-Type: application/json" -d "{\"status\":\"PREPARING\"}"
curl -s -w "\n[%{http_code}]\n" -X PATCH http://localhost:3000/api/orders/00000000-0000-0000-0000-000000000000/status -H "Content-Type: application/json" -d "{\"status\":\"PREPARING\"}"
```

**Expected:** `400` invalid status; `400` invalid UUID; `404` order not
found.

Note `status` is case-**sensitive** (it comes from buttons, not typing),
unlike `orderNumber` and `referenceNumber`, which customers type and which
are normalized.

---

> **TODO(task 5): none of these routes are protected.** `PATCH .../status`,
> `.../payment/verify`, `.../payment/reject` and `.../payment/attempts` are
> admin actions — verify in particular asserts that money was received —
> and `POST .../payment/reference` is customer-facing and needs rate
> limiting. Every route file carries a matching TODO comment.

---

## Service-layer checks

The whole lifecycle, including the reject-and-resubmit loop, without the
HTTP layer:

```bash
npx tsx scripts/verify-payment-flow.ts
```

37 checks. Creates three throwaway orders and a throwaway slot, and deletes
all of it at the end.

The transition map on its own, as pure logic across all 256
status/type/method combinations:

```bash
npx tsx scripts/verify-order-status-map.ts
```

**Do not pipe either script through `head`.** Closing the pipe kills the
process with SIGPIPE before its cleanup runs, leaving test rows behind that
will collide with the next run. Redirect to a file instead.
