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
| 11 | GCash screen + public payment read |
| 12 | Order tracking page |
| 13 | Broken links repaired + scripts/verify-links.ts |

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

## 11. GCash screen — done, unverified in a browser

`app/orders/[id]/payment/page.tsx`, `components/checkout/GcashPayment.tsx`,
`lib/gcash.ts`, and a new public read: `GET /api/orders/[id]/payment` backed by
`paymentService.getPublicPaymentState`. 28 assertions in
`scripts/verify-gcash-page.ts`; `manual-tests/gcash-payment.md` for the rest.

Why the new route: the public tracking shape omits both the order id and the
rejection reason, so a rejected customer could not learn why and would
resubmit the same wrong number.

Decisions:
- Keyed on the order's UUID, not its order number. Order numbers are
  sequential and walkable; a v4 UUID is not, so holding the link is the
  authorization. The page is `noindex` because of that.
- Allow-listed shape, so no PII reaches an unauthenticated caller.
- After submitting, the component refetches the public shape rather than
  reading the POST's response.

Still to do here:
- **Set `NEXT_PUBLIC_GCASH_NUMBER` / `_NAME` / `_QR_URL`.** Unset, the screen
  tells customers to message instead. Needs Mama F's real QR, and somebody
  has to scan it with a real GCash app.
- No screenshot upload. `proofImageUrl` exists in the schema and the API takes
  a URL, but no storage is wired up. Supabase Storage is the obvious home.

---

## 12. Order tracking page — done

`app/track-order/page.tsx`, `components/track/TrackOrder.tsx`,
`lib/order-status-display.ts`. 59 assertions in
`scripts/verify-track-order.ts`; `manual-tests/track-order.md` for the rest.

It had become load-bearing: checkout and the GCash screen both linked to
`/track-order`, which 404ed.

Decisions:
- Server-rendered when the URL names an order, so the links from checkout and
  payment land on a loaded page and the status survives JavaScript being off.
  The form's own lookups are client-side.
- A third status label map, for the customer rather than for my mother.
- The timeline is built per order type and payment method. CANCELLED draws no
  timeline.
- Tracking cannot offer the payment form, because that needs the order UUID
  and this route is keyed on the walkable order number.

---

## 13. Broken links — done

Four things 404ed or did nothing, on every page, and neither tsc nor eslint
can see any of it because a `href` is just a string to both:

- `/contact` had no page. It now reads `NEXT_PUBLIC_CONTACT_*` and says so
  honestly when unset. **Set those** — the GCash screen says "message us"
  when payment details are missing and needs somewhere to point.
- `/logo.png` had never existed. `public/` has been empty since `ade0a83`.
  Replaced with a text wordmark; drop a real logo in `public/` and swap the
  element if you want one, but nothing is waiting on it.
- The landing page's two CTAs were bare `<Button>`s wrapped in nothing.
- `/track-order` — fixed in task 12.

`scripts/verify-links.ts` now guards all of it: 22 assertions, no dev server
needed. It found a stale reference in its own author's comment on the first
run, and missed the navbar until it learned to read `href: "..."` inside an
object. Confirmed it fails when a link breaks, by breaking one.

---

## 14. Walk the whole thing in a browser (next)

Nothing in the customer path has been exercised by a human: menu, cart,
checkout, GCash, tracking. Everything is verified below the React layer —
schemas, services, routes, server-rendered HTML, 195 frontend assertions —
and the clicking is not.

In order: `manual-tests/checkout.md` (section 6), `manual-tests/gcash-payment.md`
(section 3), `manual-tests/track-order.md`. Placing an order writes to
production and messages my mother, so warn her first.

Set `NEXT_PUBLIC_GCASH_NUMBER`, `_NAME` and `_QR_URL` before doing the GCash
one, and scan the QR with a real GCash app.

---

## 15. Narrow the payment reference response

`POST /api/orders/[id]/payment/reference` is public and returns the whole
order, PII included, because `toPaymentFlowResponse` spreads it. The caller
already holds the UUID so nothing leaks to a third party, but it contradicts
the allow-list discipline used everywhere else. The GCash screen already
ignores that response and refetches the public shape, so narrowing it should
break nothing but `scripts/verify-payment-flow.ts` may need updating.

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
