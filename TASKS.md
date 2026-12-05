# Next tasks

Work through these in order, one at a time. Stop after each task so I can test and
commit. Read `CLAUDE.md` first.

## 0. Reconcile local with GitHub (do this first)
A review of `main` on GitHub (Dec 6, 2026) found it doesn't compile, and local
probably has work that was never pushed. Run `git status` and `git diff`, then check:
- Do `app/api/products/[id]/route.ts`, `app/api/products/[id]/availability/route.ts`
  and `manual-tests/product-api.md` exist locally?
- `services/product.service.ts` imports `@/validations/product.validation` but the
  committed file is `validations/product.validations.ts`. Rename to singular.
- `app/api/products/route.ts` calls `productService.findMenuProducts()`, which only
  exists on the repository. Rewrite it in the Category route style (query schema,
  pagination, `successResponse`, `handleApiError`).
- `lib/pagination.ts` `getPaginationParams` returns only `{ skip, take }`, but
  product and order services read `page` and `limit` from it, and `getAllOrders`
  can pass `page`/`limit` as undefined. Make it return `{ skip, take, page, limit }`
  with defaults.
- `zod` is in `package-lock.json` but not `package.json`. Run `npm install zod@4.4.3`.
Done when `npx tsc --noEmit` passes (ignore any frontend scaffolding errors, list them
separately) and products work by curl. Then commit and push.

## 1. TimeSlot CRUD
Repository, service, validation, routes (`/api/time-slots`, `/api/time-slots/[id]`),
manual test doc. `endTime` must be after `startTime`; `maxOrders` ≥ 1. Add a unique
constraint on `(startTime, endTime)` via migration. Public list returns only
available, future slots; admin list can include all. Use `isAvailable` as the
"turn off" switch (no hard delete if it has orders).

## 2. Safe order tracking + money normalization
- Order numbers are sequential, so `GET /api/orders/track/[orderNumber]` lets
  anyone enumerate every customer's name, phone and address. Return only a public
  shape (orderNumber, status, orderType, items with names/qty/price, totalAmount,
  time slot, payment status), or require the phone number as a second check.
- `GET /api/orders` (full list) is admin-only; mark it with a TODO until auth exists.
- Convert `totalAmount` and item `price` with `toNumber` in all order responses.
- Merge duplicate product lines in `createOrder` before pricing.

## 3. Order status transitions + Payment
- A validated transition map. GCash orders go PENDING → AWAITING_PAYMENT_VERIFICATION
  (once a reference is submitted) → CONFIRMED only after verification. PICKUP goes to
  READY_FOR_PICKUP, DELIVERY to OUT_FOR_DELIVERY. Any non-final state → CANCELLED.
- Create the Payment row with the order. Endpoint for the customer to submit the GCash
  reference number; admin verify/reject (rejection policy: ask me).
- Unique constraint on `Payment.referenceNumber` so one payment can't cover two orders.
- Indexes on `Order.status`, `Order.createdAt`, `Order.timeSlotId`.

## 4. Telegram bot
- On new order, send my mother a message with all details (order number, customer,
  phone, address, type, slot, items, total, payment method and reference).
- For GCash, inline buttons **Verify** / **Reject** → webhook route → the same status
  service from task 3. Also buttons for the next status (Preparing, Ready, etc.).
- Webhook security: check Telegram's `X-Telegram-Bot-Api-Secret-Token` header and
  only accept updates from her chat ID (env var). Bot token in env, never committed.
- A notification failure must never fail the order itself.

## 5. Admin auth (before any deploy)
Supabase Auth; protect every write route and the admin reads. Rate-limit public
order creation.

## Later
Customer frontend (menu, Zustand cart, checkout, GCash screen, tracking), small admin
dashboard, image upload to Supabase Storage, analytics, Vercel deploy, and deciding
whether to stay on Supabase free tier (auto-pause is risky for a live shop).
