# Next tasks

Work through these in order, one at a time. Stop after each task so I can test and
commit. Read `CLAUDE.md` first.

## Done (Dec 6, 2026)

Tasks 0-5 are finished, pushed, and each has a manual test doc in `manual-tests/`
plus a verification script in `scripts/`:

| | |
| --- | --- |
| 0 | Reconcile local with GitHub — compiles, products work |
| 1 | TimeSlot CRUD |
| 2 | Safe order tracking + money normalization |
| 3 | Order status transitions + Payment |
| 4 | Telegram bot (notifications, webhook, verify/reject buttons) |
| 5 | Admin auth (Supabase) + rate limiting |

Backend is complete: 18 route handlers, 10 verification scripts, all passing.
Run them all before starting anything below — they are the regression net.

---

## 6. Deploy to Vercel (in progress)

Runbook is written: `docs/deploy.md`. The repo is deploy-ready (postinstall hook
for `prisma generate`, `DIRECT_URL` documented as a build-time requirement,
`dotenv` out of runtime code). What is left is mine to do in the Vercel and
Supabase dashboards.

The point is **not** the UI. It is that Telegram has never actually called the
webhook — everything so far was faked updates POSTed at localhost, because
Telegram cannot reach a private machine. Done when a real order placed against
the Vercel host sends a real Telegram message and **pressing a button moves the
order**.

Decide while doing it (`docs/deploy.md` has the runbook for both):
- a second Supabase project for production, so test orders stop landing in the
  same tables as real ones
- whether the free tier's auto-pause is acceptable for a shop taking real money

---

## 7. Menu page with real products

The landing page exists (`app/page.tsx`) with a palette and a small UI kit
(`components/ui/`: Button, Card, Container, Section — cream `#FFF8F1`, orange
`#F47C20`, brown `#3D2418`). Everything is hardcoded; nothing fetches yet.

- `components/home/Hero.tsx` and `components/home/FeaturedProducts.tsx` are
  **empty files** — `app/page.tsx` inlines both. Either fill them or delete them;
  empty modules are worse than neither.
- A menu page listing available, non-archived products grouped by category.
- Each box size is its own Product (no variants), so the card shows name, price
  and an add-to-cart button, nothing else.
- Unavailable products: shown greyed out, or hidden? My call — but be consistent
  with what the public API already does, which is hide them.

**Architecture question, ask me before writing it:** a Server Component can
import `productService` directly, or it can `fetch` our own
`/api/products` over HTTP. The services are tested and the routes are tested;
calling the service skips a pointless network hop, calling the route keeps one
path through the code. This is the Spring Boot instinct that does not transfer,
so explain the trade-off before picking.

Done when the menu renders real database products and `npx tsc --noEmit` passes.

---

## 8. Cart (Zustand)

- Client-side only; no cart table in the database.
- Add, remove, change quantity, clear. Persist to `localStorage` so a refresh
  does not lose it.
- Show a running total, but remember the server recomputes every total at
  checkout — the cart's total is for display and must never be trusted as input.
- Duplicate lines for the same product are already merged server-side in
  `createOrder`; the cart should merge them too, so the displayed total matches
  what comes back.

---

## 9. Checkout

- Name, phone, order type (PICKUP/DELIVERY), address when DELIVERY, time slot,
  payment method. No accounts.
- The time slot picker reads `GET /api/time-slots`, which already returns only
  future, available slots.
- Reuse `validations/order.validation.ts` on the client so the browser and the
  server agree on the rules. Note that schemas with transforms export `z.input`
  types, not `z.infer`.
- Handle the real failures the API already returns: slot full (409), product
  unavailable (400), slot vanished (404). A full slot while someone is filling
  the form is the normal case, not the edge case.

---

## 10. GCash screen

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

## 11. Order tracking page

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
