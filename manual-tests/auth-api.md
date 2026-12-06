# Admin Auth & Rate Limiting — Manual Test Checklist

> **Windows note:** placeholders are written `TOKEN_HERE`, not `<TOKEN>`. In
> `cmd.exe` the `<` and `>` characters are redirection operators, so a
> bracketed placeholder fails with "The system cannot find the file
> specified" before curl ever runs.

Prerequisites:
- `.env` has `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
  `ADMIN_EMAILS`, `RATE_LIMIT_SALT` (see `.env.example`)
- The admin user exists in Supabase (Authentication -> Users), created with
  **Auto Confirm User** ticked
- Public signup is **off** (Authentication -> Sign In / Providers -> Email)
- Dev server running, restarted since the last `prisma generate`

---

## How the model works

There are no customer accounts. The only account is the shop owner's, so
"authenticated" and "admin" are nearly the same — but not identical. A
request is admin only when **both** hold:

1. it carries a valid Supabase access token, and
2. that token's email is listed in `ADMIN_EMAILS`

Two independent barriers. A signup toggle flipped in the dashboard, or a
customer-account feature added later, cannot silently mint admins.

Status codes are kept distinct on purpose:

| Code | Meaning |
|---|---|
| `401 UNAUTHORIZED` | no token, or the token is invalid/expired |
| `403 FORBIDDEN` | valid token, but the email is not on the allowlist |
| `500 AUTH_NOT_CONFIGURED` | server is missing Supabase env vars, so it refuses everything |

Collapsing 401 and 403 would leave an admin debugging a failed login unable
to tell a stale token from a missing allowlist entry.

---

## 1. Get a token

```bash
npx tsx scripts/admin-login.ts owner@example.com "her-password"
```

Or put `ADMIN_TEST_EMAIL` / `ADMIN_TEST_PASSWORD` in `.env` and run it with
no arguments, to keep the password out of your shell history.

**Expected:** the email, `On ADMIN_EMAILS allowlist : true`, an expiry, and
the token. If the allowlist line says `false`, the token will authenticate
but every admin route will answer `403` — add the email to `ADMIN_EMAILS`.

If login fails with "Invalid login credentials", the usual cause is the user
being created **without** Auto Confirm User, leaving the email unconfirmed.

Then, in Git Bash:

```bash
TOKEN='paste-the-token-here'
```

Tokens expire (one hour by default). A sudden run of `401`s on routes that
worked a moment ago means re-run the login script.

---

## 2. Public routes need no token (expect 200)

```bash
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/api/products
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/api/categories
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/api/time-slots
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/api/orders/track/MFE-000025
```

**Expected:** `200` for all four. These are the customer-facing menu and
tracking; breaking them breaks the shop.

---

## 3. The customer's two writes need no token (expect 201 / 200)

```bash
curl -X POST http://localhost:3000/api/orders -H "Content-Type: application/json" -d "{\"customerName\":\"Auth Test\",\"customerPhone\":\"09170000009\",\"orderType\":\"PICKUP\",\"timeSlotId\":\"SLOT_ID_HERE\",\"paymentMethod\":\"GCASH\",\"items\":[{\"productId\":\"PRODUCT_ID_HERE\",\"quantity\":1}]}"
curl -X POST http://localhost:3000/api/orders/ORDER_ID_HERE/payment/reference -H "Content-Type: application/json" -d "{\"referenceNumber\":\"5555566666777\"}"
```

**Expected:** `201` and `200`. There are no customer accounts, so these are
unauthenticated by design — which is why both are rate-limited.

---

## 4. Every admin route refuses an anonymous caller (expect 401)

```bash
curl -s -o /dev/null -w "orders          %{http_code}\n" http://localhost:3000/api/orders
curl -s -o /dev/null -w "order by id     %{http_code}\n" http://localhost:3000/api/orders/ORDER_ID_HERE
curl -s -o /dev/null -w "status read     %{http_code}\n" http://localhost:3000/api/orders/ORDER_ID_HERE/status
curl -s -o /dev/null -w "status write    %{http_code}\n" -X PATCH http://localhost:3000/api/orders/ORDER_ID_HERE/status -H "Content-Type: application/json" -d "{\"status\":\"PREPARING\"}"
curl -s -o /dev/null -w "payment verify  %{http_code}\n" -X PATCH http://localhost:3000/api/orders/ORDER_ID_HERE/payment/verify
curl -s -o /dev/null -w "payment reject  %{http_code}\n" -X PATCH http://localhost:3000/api/orders/ORDER_ID_HERE/payment/reject
curl -s -o /dev/null -w "attempts        %{http_code}\n" http://localhost:3000/api/orders/ORDER_ID_HERE/payment/attempts
curl -s -o /dev/null -w "product create  %{http_code}\n" -X POST http://localhost:3000/api/products -H "Content-Type: application/json" -d "{\"categoryId\":\"CATEGORY_ID_HERE\",\"name\":\"Nope\",\"price\":\"1.00\"}"
curl -s -o /dev/null -w "product update  %{http_code}\n" -X PATCH http://localhost:3000/api/products/PRODUCT_ID_HERE -H "Content-Type: application/json" -d "{\"price\":\"1.00\"}"
curl -s -o /dev/null -w "product archive %{http_code}\n" -X DELETE http://localhost:3000/api/products/PRODUCT_ID_HERE
curl -s -o /dev/null -w "availability    %{http_code}\n" -X PATCH http://localhost:3000/api/products/PRODUCT_ID_HERE/availability -H "Content-Type: application/json" -d "{\"isAvailable\":false}"
curl -s -o /dev/null -w "category create %{http_code}\n" -X POST http://localhost:3000/api/categories -H "Content-Type: application/json" -d "{\"name\":\"Nope\"}"
curl -s -o /dev/null -w "reorder         %{http_code}\n" -X PATCH http://localhost:3000/api/categories/reorder -H "Content-Type: application/json" -d "{\"items\":[{\"id\":\"CATEGORY_ID_HERE\",\"displayOrder\":9}]}"
curl -s -o /dev/null -w "slot create     %{http_code}\n" -X POST http://localhost:3000/api/time-slots -H "Content-Type: application/json" -d "{\"startTime\":\"2027-03-01T06:00:00Z\",\"endTime\":\"2027-03-01T07:00:00Z\",\"maxOrders\":5}"
curl -s -o /dev/null -w "slot read       %{http_code}\n" http://localhost:3000/api/time-slots/SLOT_ID_HERE
curl -s -o /dev/null -w "slot avail      %{http_code}\n" -X PATCH http://localhost:3000/api/time-slots/SLOT_ID_HERE/availability -H "Content-Type: application/json" -d "{\"isAvailable\":false}"
curl -s -o /dev/null -w "slot delete     %{http_code}\n" -X DELETE http://localhost:3000/api/time-slots/SLOT_ID_HERE
```

**Expected:** `401` for every line. Any `200`, `400` or `404` means that
route is reachable without auth — a `400` is just as bad as a `200`, since
it proves the handler ran before any auth check.

Note `GET /api/time-slots/SLOT_ID_HERE` is admin-only **even as a read**: it
returns past and unavailable slots, which the public list deliberately
hides.

---

## 5. Admin-only query flags (expect 200 plain, 401 with flags)

The list routes are public, but their flags are an admin view:

```bash
curl -s -o /dev/null -w "%{http_code}\n" "http://localhost:3000/api/products"
curl -s -o /dev/null -w "%{http_code}\n" "http://localhost:3000/api/products?includeArchived=true"
curl -s -o /dev/null -w "%{http_code}\n" "http://localhost:3000/api/time-slots?includePast=true"
curl -s -o /dev/null -w "%{http_code}\n" "http://localhost:3000/api/categories?includeArchived=true"
```

**Expected:** `200`, then `401` for the three flagged ones.

This was a real hole: before auth, the "public list" was public in name
only, since anyone could pass `?includePast=true` and see everything. The
flags are refused rather than silently ignored, so an admin is never left
wondering why their filter did nothing.

---

## 6. Malformed credentials (expect 401)

```bash
curl -s http://localhost:3000/api/orders -H "Authorization: Basic abc123"
curl -s http://localhost:3000/api/orders -H "Authorization: Bearer not-a-real-token"
curl -s http://localhost:3000/api/orders -H "Authorization: Bearer "
```

**Expected:** `401` each. The wrong scheme and the empty bearer report the
missing-token message; a malformed token reports
`Invalid or expired access token`, because it is checked against Supabase
rather than merely decoded — so a forged or expired JWT cannot pass.

---

## 7. A valid admin token works (expect 200)

```bash
curl -s -o /dev/null -w "%{http_code}\n" -H "Authorization: Bearer $TOKEN" http://localhost:3000/api/orders
curl -s -H "Authorization: Bearer $TOKEN" "http://localhost:3000/api/time-slots?includePast=true" | jq ".data.pagination"
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:3000/api/orders/ORDER_ID_HERE/payment/attempts | jq
```

**Expected:** `200`, and the admin list shows a **higher** `total` than the
public one, since past and unavailable slots are now included.

---

## 8. A non-admin account is refused (expect 403)

Only testable if you have a second Supabase user whose email is **not** in
`ADMIN_EMAILS`. Log in as them and retry case 7.

**Expected:** `403`, `Admin access required`. The message deliberately does
not echo the email back or say whether the account exists; an authenticated
non-admin learns only that they are not an admin.

---

## 9. Missing configuration fails closed (expect 500)

Temporarily comment out `ADMIN_EMAILS` in `.env`, restart the dev server,
and retry any admin route.

**Expected:** `500 AUTH_NOT_CONFIGURED`, not `200`. With no allowlist there
is no way to identify an admin, so nobody is one. Restore `.env` and
restart afterwards.

---

## 10. Rate limiting (expect 429)

Limits: `createOrder` 10/10min, `submitPaymentReference` 20/10min,
`trackOrder` 30/min — per client, deliberately generous so a household or a
mobile network behind one NAT is not locked out.

```bash
for i in $(seq 1 34); do curl -s -o /dev/null -w "%{http_code} " -H "x-forwarded-for: 203.0.113.77" http://localhost:3000/api/orders/track/MFE-000025; done; echo
```

**Expected:** thirty `200`s then `429`s.

Check the headers and body:

```bash
curl -s -D - -o /dev/null -H "x-forwarded-for: 203.0.113.77" http://localhost:3000/api/orders/track/MFE-000025 | grep -i "^HTTP/\|^retry-after"
```

**Expected:** `429 Too Many Requests` and a `Retry-After` in seconds.

A different IP is unaffected:

```bash
curl -s -o /dev/null -w "%{http_code}\n" -H "x-forwarded-for: 198.51.100.5" http://localhost:3000/api/orders/track/MFE-000025
```

**Expected:** `200`.

Locally there is no `x-forwarded-for` unless you send one, so all real
browser traffic collapses to a single `local` client — correct for dev, but
it means you must pass the header to simulate separate callers.

---

## Service-layer checks

```bash
npx tsx scripts/verify-rate-limit.ts
```

16 checks including the concurrency case: 20 simultaneous calls, exactly 10
admitted. A read-then-write limiter would over-admit there. Self-cleaning.

**Do not pipe it through `head`** — SIGPIPE kills the script before cleanup.

---

> **Not yet covered:** cookie-based sessions. `lib/auth.ts` reads a Bearer
> token only, because there is no admin UI to produce a cookie. When the
> admin dashboard arrives, `readAccessToken` is the single function to
> extend — every caller goes through it.
>
> **Task 4 note:** the Telegram webhook must NOT use `requireAdmin`. It is
> called by Telegram, not by a logged-in human, so it authenticates with
> the `X-Telegram-Bot-Api-Secret-Token` header and a chat-ID allowlist
> instead.
