# Next tasks

Work through these in order, one at a time. Stop after each task so I can test and
commit. Read `CLAUDE.md` first.

## Done (Dec 6-10, 2026)

Tasks 0-15 are finished and pushed, each with a manual test doc in `manual-tests/`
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
| 15 | Public payment POST no longer returns PII |
| 14 | Walked the whole customer path in a browser (Dec 10) |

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

## 10. Checkout — done, and walked in a browser (task 14)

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

## 11. GCash screen — done, and walked in a browser (task 14)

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

`GCASH_NUMBER` / `_NAME` / `_QR_URL` are set locally and the QR has been
scanned with a real GCash app — it resolves to her account. The QR is hosted
in a public Supabase Storage bucket rather than committed, so it is
replaceable without a deploy and stays out of a public repo. **Not yet set on
Vercel** — see task 16.

Still to do here: no screenshot upload. `proofImageUrl` exists in the schema
and the API takes a URL, but no storage is wired up for customer uploads.
Supabase Storage is the obvious home now that a bucket exists.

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

- `/contact` had no page. It now reads `CONTACT_*` and says so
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

## 14. Walked the whole customer path — done, Dec 10 2026

Menu, cart, checkout, GCash, tracking, all clicked on a real phone and a real
Telegram account. It found two bugs that 195 assertions had not, and both are
fixed:

- **No notification when a GCash reference was submitted.** `notifyNewOrder`
  fired at PENDING, where there correctly are no verify/reject buttons, and
  nothing fired when the payment arrived. The money came in and the order sat
  there. `notifyPaymentReference` now sends a second message — a new one, not
  an edit, because Telegram does not notify about edits. Fixed in `8faea28`
  and confirmed working on her phone.
- **A full time slot came back after the 409 and stayed selected**, so the
  retry failed identically — the opposite of what I had claimed. The slot list
  does not exclude slots at capacity, so only the form can know which one
  rejected it. Fixed in `50579a3`.

Smaller things it found:
- The QR was 224px and could not be scanned without zooming. Now 288/320px
  and opens full size.
- GCash masks the payee name, so `GCASH_NAME` holds the masked string and the
  label reads "GCash will show" rather than "Name".
- The `GCASH_*` and `CONTACT_*` vars did not need `NEXT_PUBLIC_`: both are
  read in Server Components. Vercel's warning prompted the check.

What held up exactly as designed: validation, the pickup/delivery address
drop, cancelled orders drawing no timeline, COD timelines omitting the payment
step, server-rendered tracking with JavaScript off, the double-submit guard,
the offline message, and the status wording.

Prisma Studio shows timestamps in UTC, so anything before 8am Manila looks
like the previous day. Not a bug; it cost confusion once.

---

## 15. Narrow the payment reference response — done

`submitReference` now returns the allow-listed `toPublicPaymentState` shape
instead of the whole order. `verify()` and `reject()` keep the full shape on
purpose — both are behind `requireAdmin` — and there is an assertion for that
too, so narrowing one is not later mistaken for a job half finished.

No caller read the old response, and `verify-payment-flow` passes unchanged.

---

## 16. Two things still outstanding

1. ~~**Rename the env vars**~~ — done, renamed and redeployed.
2. **Re-test the slot-full case** against `50579a3` to confirm the slot now
   disappears without a page refresh. (Still yours to do in a browser.)

Optional, not blocking: make `GET /api/time-slots` exclude slots already at
capacity, so a full slot is never offered. It does not replace the client-side
fix — someone can always take the last place while the form is open — but it
would stop the common case from happening at all.

---

## 17. Rolling time slots — done, Dec 10 2026

The shop was 6 days from going silently dead. The seed script opened slots
once; nothing opened any after. When the last one passed, checkout would have
said "There are no available times right now" forever — no error, no alert,
and my mother cannot create a slot herself.

- `lib/shop-hours.ts` — the shop's hours in one place (`MANILA_OFFSET`,
  `DAILY_WINDOWS`, `DEFAULT_DAYS_AHEAD = 14`, `plannedSlots`). `scripts/seed.ts`
  now imports it instead of keeping its own copy.
- `timeSlotService.ensureRollingWindow()` — creates only the windows missing
  from the next 14 days. Idempotent with no "last run" bookkeeping, which is
  the part that usually rots, and it never touches an existing slot.
- `timeSlotRepository.countBookable(now)` — the number in the job's report.
- `POST|GET /api/cron/time-slots` — guarded by `CRON_SECRET`, not
  `requireAdmin`: cron has no Supabase session and never will. Fails closed
  with no secret set.
- `vercel.json` — `0 17 * * *`, which is 1:00 AM Manila, daily.
- `scripts/verify-rollover.ts` — 10 assertions. `manual-tests/time-slot-rollover.md`.

Runway went from 6.0 days to 14.0 days, and now re-extends every night.

The job also reports through Telegram now (`notifyRollover`), and the rule
is what makes it useful: an alarm whenever the runway drops below 7 days, a
single quiet line when slots were opened, and **silence when there was
nothing to do**. The job runs nightly and usually has nothing to say; a
message every morning would be noise in the chat she uses to run the shop,
and noise is how a real alert gets ignored.

Known gap, and it is a real one: a cron that never fires cannot alert
anyone. This catches a job that runs and fails, not one that stopped being
scheduled. The runway number in the quiet line is the signal — if it stops
moving forward, something upstream is broken. The proper fix is an external
pinger hitting the endpoint, so the watcher is not the thing being watched.

---

## 18. Product availability she can control — done, Dec 10 2026

`isAvailable` existed from day one, but the only way to flip it was `PATCH
/api/products/:id/availability` with an admin bearer token — my laptop. So
when she ran out of ham and cheese on a Saturday, the site kept selling it.

She sends `/menu` to the bot and gets one message with a button per
product. Tapping one marks it sold out or puts it back on sale, and the
message rewrites itself in place.

- `productRepository.findOwnerMenuProducts()` — every live product,
  available or not. Not `findMenuProducts`, which hides unavailable ones
  because that one serves the customer; she needs to see the switched-off
  ones to switch them back on.
- `productService.getOwnerMenu()` / `toggleAvailability(id)`. A **toggle**,
  not a setter: the button has no idea what the current value is, and a
  stale button from yesterday carrying "set available" would re-apply
  yesterday's intent.
- `encodeToggleProductCallback` -> `pa:<uuid>`, 39 of Telegram's 64 bytes.
- `notificationService.sendProductMenu` / `refreshProductMenu`. The refresh
  edits in place, because an edit sends no notification and she is already
  looking at the message.
- The webhook now handles typed commands at all — `/menu`, `/help`, and a
  help reply to anything else. A message from a chat that is not hers gets
  no reply whatsoever.
- `telegram-setup.ts set-commands` registers `/menu` in Telegram's command
  button, so she does not have to remember it.
- `scripts/verify-product-toggle.ts` — 13 assertions.
  `manual-tests/product-availability.md`.

Still mine to do: prices, adding products, descriptions.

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
