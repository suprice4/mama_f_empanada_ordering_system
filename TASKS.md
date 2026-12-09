# Next tasks

Work through these in order, one at a time. Stop after each task so I can test and
commit. Read `CLAUDE.md` first.

## Done (Dec 6-9, 2026)

Tasks 0-8 are finished and pushed, each with a manual test doc in `manual-tests/`
plus a verification script in `scripts/`:

| | |
| --- | --- |
| 0 | Reconcile local with GitHub — compiles, products work |
| 1 | TimeSlot CRUD |
| 2 | Safe order tracking + money normalization |
| 3 | Order status transitions + Payment |
| 4 | Telegram bot (notifications, webhook, verify/reject buttons) |
| 5 | Admin auth (Supabase) + rate limiting |
| 6 | Deployed to Vercel — a real Telegram button press moved a real order |
| 7 | Menu page: real products, grouped by category |
| 8 | Cart (Zustand + localStorage) |
| 9 | Seed script (the database split is deferred — see below) |
| 10 | Checkout: form, slot picker, shared validation, failure handling |

Backend is complete: 18 route handlers. 13 verification scripts, all passing.
Run them all before starting anything below — they are the regression net.

---

## 6-8 — done, kept for the decisions in them

Deploy: `docs/deploy.md` is the runbook. Live at
<https://mama-f-empanada-ordering-system.vercel.app>, Singapore region,
auto-deploys on push to `main`. The Telegram webhook is registered against
production and a real inline button moved a real order to CANCELLED.

Menu: `app/menu/page.tsx` is a **Server Component importing `productService`
directly**, not fetching our own `/api/products`. The page and the Route Handler
are peers — both go Service → Repository → Prisma — so the HTTP hop would buy
nothing. The API routes stay for the browser and the Telegram bot. It carries
`export const dynamic = "force-dynamic"`, without which Next prerenders the menu
at build time and the `isAvailable` toggle silently stops working.

Cart: the arithmetic is pure functions in `lib/cart.ts`; `lib/cart.store.ts` is
Zustand wiring only. Only the add button is a client component — the menu page
stays a Server Component, because a client component cannot import
`productService`. The badge and the cart lines wait on a `hydrated` flag, since
the server has no `localStorage` and always renders an empty cart.

Still open, none of it blocking:
- Beef Empanada (₱55) is archived. It looks like pre-by-the-box pricing rather
  than an accident, so it stays off the menu. `scripts/unarchive-product.ts`
  (dry-run by default) is the way back if that is wrong.
- `MFE-000061` and time slot `d007bae5` are test rows still in the database.
- `ADMIN_TEST_PASSWORD` is plaintext in `.env`.

---

## 9. Seed script — done. Database split — deferred on purpose

`scripts/seed.ts` is written and applied: 14 bookable slots now exist (two
windows a day for a week, Manila time), where before there were none at all, so
no order could have been placed through any path. Idempotent, dry-run by
default.

**The second Supabase project is deliberately not happening yet.** The shop is
not taking customer orders, so two projects would protect data that does not
exist. The trigger is the checkout page going live to real customers, not a
date. Written down in the README's "Known limitation" section and in
`docs/deploy.md`.

What that leaves standing, knowingly:
- Local scripts touch the same tables the deployed app uses.
- `POST /api/orders` is public and rate-limited, and now that slots exist it
  would accept a real order. Nothing links to it.
- `MFE-000061` and slot `d007bae5` are still test rows in the database.
- `ADMIN_TEST_PASSWORD` is still plaintext in `.env`.

---

## 10. Checkout — done, except for one path I could not verify

Built: `app/checkout/page.tsx` (Server Component shell),
`components/checkout/CheckoutForm.tsx`, `lib/api-client.ts`, `lib/format.ts`.
40 assertions across `scripts/verify-checkout.ts` and `verify-api-client.ts`.

**Nobody has placed a real order through the form yet.** Doing it sends a real
Telegram message to Mama F and writes a real row to the production database,
since both environments share one Supabase project. `manual-tests/checkout.md`
is the click-through, and section 6 — a slot filling up while the form is
open — is the one worth the effort.

Decisions in it, so they are not re-litigated:
- The form parses with the same `createOrderSchema` as the service. The server
  re-parses anyway; a client check is a courtesy, not a boundary.
- A 409 is normal flow, not an exception. `lib/api-client.ts` returns a result
  union rather than throwing, so both branches are forced at every call site.
- The cart is cleared only after a successful response.
- PICKUP payloads omit `deliveryAddress` entirely, which is the form's job —
  the schema would allow one through.
- Slots are formatted in `Asia/Manila`, not the viewer's zone.

---

## 11. GCash screen (next)

- After placing a GCash order: show the QR, take a reference number, optionally
  a screenshot.
- `POST /api/orders/[id]/payment/reference` is public on purpose and already
  rate-limited.
- Submitting moves the order to AWAITING_PAYMENT_VERIFICATION, which is what
  puts the Verify / Not found / Wrong amount buttons in Telegram.
- A rejection sends the order back to PENDING with a reason, so this screen must
  handle "your reference was rejected, here is why, try again" — not a dead end.
- Screenshot upload needs Supabase Storage, which is not built yet.
  `Payment.proofImageUrl` exists in the schema. Either do Storage first or ship
  this reference-only.

---

## 12. Order tracking page

- `GET /api/orders/track/[orderNumber]` already returns a deliberately PII-free
  shape — no name, phone or address. Do not add them back to make the page
  friendlier; that endpoint is public and order numbers are sequential.
- Show status, items, total, time slot, payment status.

---

## Later

- Admin dashboard (order list, product/time-slot management). Low urgency:
  Telegram is already my mother's admin screen.
- Image upload to Supabase Storage — product photos and GCash proof.
- A seed script. A fresh database has no products, categories or time slots, so
  the menu is empty and no order can be placed. `scripts/create-timeslot.ts` is
  the pattern. Prisma Studio writes empty-string UUIDs, so insert via scripts.
- Analytics.
- Housekeeping: the `Test Empanada` product (₱9.99, unavailable) is test data
  still in the database.
