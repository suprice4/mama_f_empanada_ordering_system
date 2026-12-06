# Order API — Manual Test Cases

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

Base URL: `http://localhost:3000/api/orders`

## 1. Create order — PICKUP (success)
```bash
curl -s -X POST http://localhost:3000/api/orders -H "Content-Type: application/json" -d "{\"customerName\":\"Juan Dela Cruz\",\"customerPhone\":\"09171234567\",\"orderType\":\"PICKUP\",\"timeSlotId\":\"VALID_TIMESLOT_ID_HERE\",\"paymentMethod\":\"COD\",\"items\":[{\"productId\":\"VALID_PRODUCT_ID_HERE\",\"quantity\":2}]}"
```
**Expected:** `200`/`201`, `success: true`, `data.orderNumber` present, `data.deliveryAddress` is `null`.

## 2. Create order — DELIVERY (success, deliveryAddress required)
```bash
curl -s -X POST http://localhost:3000/api/orders -H "Content-Type: application/json" -d "{\"customerName\":\"Maria Santos\",\"customerPhone\":\"09181234567\",\"orderType\":\"DELIVERY\",\"deliveryAddress\":\"123 Mabini St, Mandaue City\",\"timeSlotId\":\"VALID_TIMESLOT_ID_HERE\",\"paymentMethod\":\"GCASH\",\"items\":[{\"productId\":\"VALID_PRODUCT_ID_HERE\",\"quantity\":1}]}"
```
**Expected:** `success: true`, `data.deliveryAddress` matches what was sent.

## 3. Validation failure — DELIVERY without deliveryAddress
```bash
curl -s -X POST http://localhost:3000/api/orders -H "Content-Type: application/json" -d "{\"customerName\":\"Maria Santos\",\"customerPhone\":\"09181234567\",\"orderType\":\"DELIVERY\",\"timeSlotId\":\"VALID_TIMESLOT_ID_HERE\",\"paymentMethod\":\"GCASH\",\"items\":[{\"productId\":\"VALID_PRODUCT_ID_HERE\",\"quantity\":1}]}"
```
**Expected:** `400`, `success: false`, error references the missing `deliveryAddress` refine rule.

## 4. Validation failure — missing required fields
```bash
curl -s -X POST http://localhost:3000/api/orders -H "Content-Type: application/json" -d "{\"orderType\":\"PICKUP\"}"
```
**Expected:** `400`, `success: false`.

## 5. 404 — nonexistent timeSlotId
```bash
curl -s -X POST http://localhost:3000/api/orders -H "Content-Type: application/json" -d "{\"customerName\":\"Test\",\"customerPhone\":\"09171234567\",\"orderType\":\"PICKUP\",\"timeSlotId\":\"00000000-0000-0000-0000-000000000000\",\"paymentMethod\":\"COD\",\"items\":[{\"productId\":\"VALID_PRODUCT_ID_HERE\",\"quantity\":1}]}"
```
**Expected:** `404`, `error.message` = "Time slot not found".

## 6. 404 — nonexistent productId
```bash
curl -s -X POST http://localhost:3000/api/orders -H "Content-Type: application/json" -d "{\"customerName\":\"Test\",\"customerPhone\":\"09171234567\",\"orderType\":\"PICKUP\",\"timeSlotId\":\"VALID_TIMESLOT_ID_HERE\",\"paymentMethod\":\"COD\",\"items\":[{\"productId\":\"00000000-0000-0000-0000-000000000000\",\"quantity\":1}]}"
```
**Expected:** `404`.

## 7. Unavailable / archived product rejection
Set a product's `isAvailable` to `false` (or `isArchived` to `true`) via DB/admin, then repeat test #1 with that product's id.
**Expected:** `400` for unavailable (message: "Product X is currently unavailable"), `404` for archived.

## 8. Time-slot-at-capacity rejection (atomicity test)
1. Create a TimeSlot with `maxOrders: 1`.
2. Create one order against it (#1) — expect success.
3. Immediately create a second order against the same slot (#2) — expect `409`, `error.message` = "This time slot is fully booked".

Optional concurrency check: the row lock is what makes this safe, so it is
worth proving. `cmd.exe` has no `&` backgrounding and no `\` continuation,
so either fire the two POSTs from two terminals side by side, or use the
script, which races them properly and asserts that exactly one wins:

```bash
npx tsx scripts/verify-order-service.ts
```

## 9. Fetch by id
```bash
curl -s http://localhost:3000/api/orders/ORDER_ID_HERE -H "Authorization: Bearer ADMIN_TOKEN_HERE"
```
**Expected:** `success: true`, full order with `items`, `timeSlot`.

## 10. Public tracking by order number — PII-free shape
```bash
curl -s http://localhost:3000/api/orders/track/MFE-000123
```
**Expected:** `success: true`, and a *deliberately reduced* shape — **not**
the same order as case 9. Exactly these keys:

`orderNumber, status, orderType, paymentMethod, paymentStatus, totalAmount,
estimatedReadyAt, createdAt, timeSlot {startTime,endTime}, items [{name,quantity,price}]`

**There must be no `customerName`, `customerPhone` or `deliveryAddress`.**
Order numbers are sequential, so this endpoint is enumerable by anyone; it is
built as an allow-list so a future schema field cannot leak in by accident.

Case-insensitive — a customer typing their receipt in lowercase still works:
```bash
curl -s http://localhost:3000/api/orders/track/mfe-000123
```
**Expected:** `200`, `orderNumber` normalized back to `MFE-000123`.

## 11. List with filters and pagination
```bash
curl -s "http://localhost:3000/api/orders?page=1&limit=5&status=PENDING&orderType=PICKUP" -H "Authorization: Bearer ADMIN_TOKEN_HERE"
```
**Expected:** `success: true`, `data.data` only contains PENDING/PICKUP orders, `data.pagination` (or equivalent) reflects page/limit/total.1

---

## 12. Tracking — malformed order number (expect 400)
```bash
curl -s -w "
[%{http_code}]
" http://localhost:3000/api/orders/track/MFE-1
curl -s -w "
[%{http_code}]
" http://localhost:3000/api/orders/track/haxx
```
**Expected:** `400`, `orderNumber: orderNumber must look like MFE-000001`.
Obvious junk never reaches the database as a lookup.

## 13. Tracking — well-formed but unknown (expect 404)
```bash
curl -s -w "
[%{http_code}]
" http://localhost:3000/api/orders/track/MFE-999999
```
**Expected:** `404`, `Order not found`.

## 14. Enumeration check — no PII anywhere in the range
Walk the sequential numbers the way an attacker would and grep the responses:
```bash
for n in 000001 000002 000003 000004 000005; do curl -s "http://localhost:3000/api/orders/track/MFE-$n" | grep -o "customerName\|customerPhone\|deliveryAddress"; done
```
**Expected:** **no output at all.** Any hit is a regression of the leak this
task closed.

(Git Bash. In PowerShell: `1..5 | % { curl -s "http://localhost:3000/api/orders/track/MFE-$($_.ToString('000000'))" | Select-String "customerName|customerPhone|deliveryAddress" }`)

## 15. Duplicate product lines are merged before pricing
Send the same `productId` twice in one order:
```bash
curl -X POST http://localhost:3000/api/orders -H "Content-Type: application/json" -d "{\"customerName\":\"Merge Test\",\"customerPhone\":\"09170000000\",\"orderType\":\"PICKUP\",\"timeSlotId\":\"SLOT_ID_HERE\",\"paymentMethod\":\"COD\",\"items\":[{\"productId\":\"PRODUCT_ID_HERE\",\"quantity\":2},{\"productId\":\"PRODUCT_ID_HERE\",\"quantity\":3}]}"
```
**Expected:** `201` with **one** item, `quantity: 5` — not two lines of 2 and 3.
`totalAmount` equals `price * 5`. Without merging the receipt and the Telegram
message would double-list the same product.

## 16. Money is a JSON number, never a Decimal object
```bash
curl -s "http://localhost:3000/api/orders?limit=5" -H "Authorization: Bearer ADMIN_TOKEN_HERE" ".data.data[] | {totalAmount, prices: [.items[].price], payment: .payment.amount}"
```
**Expected:** every value a bare number (`2700`, `450`), never an object like
`{"d":[2700],"e":3,"s":1}`. Covers `totalAmount`, each item `price`, and
`payment.amount`, on create, fetch-by-id, list and tracking alike.

## 17. Admin list is NOT yet protected
```bash
curl -s "http://localhost:3000/api/orders?limit=1" -H "Authorization: Bearer ADMIN_TOKEN_HERE" ".data.data[0] | {customerName, customerPhone, deliveryAddress}"
```
**Expected:** the real values — this route intentionally still returns full
customer PII, because it is the admin view.

> **TODO(task 5):** `GET /api/orders` is unauthenticated right now and exposes
> every customer's name, phone and address. It must go behind Supabase Auth
> before any deploy. `POST /api/orders` needs rate limiting for the same
> reason. The route file carries matching TODO comments.

---

## Service-layer check

All of the above (plus the merge arithmetic and the PII allow-list) is
asserted without the HTTP layer by:

```bash
npx tsx scripts/verify-order-shaping.ts
```

It creates one real order (merging can only be tested by placing one) and
deletes it again at the end.

The separate time-slot capacity / overbooking guarantee is covered by:

```bash
npx tsx scripts/verify-order-service.ts
```
