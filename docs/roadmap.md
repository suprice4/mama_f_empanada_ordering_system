# What is not built, and what could be

Written Dec 11 2026, when the customer path first worked end to end in
production.

This is the honest list. Some of it is missing on purpose and should stay
missing; some of it is a real gap I have not got to. The difference matters,
so each item says which it is.

`TASKS.md` is the log of what was done and why. This is the opposite: what
was not.

---

## Deliberately absent — do not "fix" these without a reason

**No customer accounts.** Checkout takes a name, a phone number and an
address. Nobody signs up, nobody logs in, nobody can lose a password. The
order's UUID in the tracking URL is the capability token — unguessable, and
enough. Adding accounts would add a login screen, a password reset flow and
a table of personal data to protect, in exchange for a convenience nobody
asked for.

**No payment gateway.** GCash is a QR code, a reference number she checks
by eye, and a Verify button in Telegram. A gateway would mean fees, a
merchant account and PCI questions, for a shop that takes a handful of
orders a day.

**No inventory.** Everything is made to order. `isAvailable` is the only
switch, and she controls it from Telegram. Stock counts would be a number
that is wrong by lunchtime.

**No admin dashboard.** Telegram is her admin screen, and it is a better
one than I would build: already installed, already how she talks to people,
works on her phone, and notifies her without her opening anything. A web
dashboard would be a second place to look.

**No variants.** A box of 10 is its own Product. "Size" as an option on a
product would be the start of a configurator for a shop that sells three
things.

---

## Real gaps, roughly in the order I would do them

### 1. An external pinger for the rollover cron

**Why it matters:** the time-slot rollover is the one piece whose failure is
silent and total. If it stops, the window drains over two weeks and then
checkout cannot take any order at all.

The job reports to Telegram now, but that only catches a job that *runs and
fails*. A cron that stops being scheduled sends nothing, and silence is
indistinguishable from a quiet healthy night. Vercel's scheduler already
skipped one night (Dec 10) for reasons I never established.

**The fix:** a free external scheduler (cron-job.org, UptimeRobot) doing a
daily `POST /api/cron/time-slots` with the `Authorization: Bearer
$CRON_SECRET` header. The endpoint is idempotent, so two schedulers hitting
it is harmless — the second one finds nothing to create. Then the watcher is
not the thing being watched.

Thirty minutes, and it removes the only remaining way this shop dies without
telling anyone.

### 2. Split dev and production databases

**Why it matters:** local scripts write to the same tables the live site
reads. Every verification run touches production. That was fine while the
only orders were mine; it stops being fine the day a stranger's order is in
there.

`scripts/seed.ts` exists precisely so a new Supabase project becomes usable
in one command. The runbook is in [`deploy.md`](deploy.md) under "Splitting
dev and production databases".

See the note in [`../README.md`](../README.md) — the trigger has now been
met, so this is overdue rather than deferred.

### 3. GCash proof-of-payment upload

**Why it matters:** `Payment.proofImageUrl` exists on the model and nothing
fills it. The GCash screen asks for a reference number only, so she verifies
against a number the customer typed, with no screenshot to check it against.

Needs a Supabase Storage bucket, a signed upload URL from a Route Handler
(never a direct client upload with a public key), and the image attached to
the Telegram message so she can see it next to the Verify button. The QR
image already lives in a public bucket, so the Storage setup is half done.

### 4. A "sold out" badge instead of hiding the product

Today an unavailable product vanishes from the menu entirely. That is
`findMenuProducts` doing what it was written to do, but it means a customer
cannot see that Ham & Cheese exists at all on a day she is out of it, which
is worse for her than showing it greyed out — people come back for a thing
they know you sell.

Customer-facing design choice, not a bug. Worth asking her.

### 5. Price and product editing from Telegram

She can mark things sold out. She cannot change a price, add a product or
fix a description — those need me and a deploy. The availability toggle
(`pa:<uuid>` callbacks, `productService.toggleAvailability`) is the pattern
to copy, but editing text over inline buttons needs a multi-step
conversation, which the webhook has no concept of. It would need somewhere
to keep "she is halfway through typing a price".

Not urgent: prices change a few times a year.

### 6. Order history and numbers she can read

There is no way for her to ask "how many orders last Saturday?" except
scrolling Telegram. A `/today` and `/week` command returning counts and
totals would be cheap — one query each, same shape as `sendProductMenu` —
and is probably the first thing she asks for once the shop is actually busy.

### 7. Smaller things, genuinely optional

- `GET /api/time-slots` does not exclude slots already at capacity. The
  checkout form removes a full slot after a 409, so the common case is
  handled, but offering a slot that cannot be booked is still wrong.
- The shop's hours are fixed in `lib/shop-hours.ts`. Changing opening times
  needs a deploy.
- No analytics. No idea how many people reach checkout and leave.
- Product photos. The menu is text, and `imageUrl` is unused.
- No automated test runner — the `scripts/verify-*.ts` suite is the
  regression net and has to be run by hand, one file at a time. An `npm run
  verify` that runs the ones not needing a database would be a start.

---

## The thing I would actually do first

None of the above.

Nobody outside my family has used this. Every item on this list is my guess
about what matters, and a week of real orders will be worth more than all of
it — it will reorder this list, delete some of it, and add something neither
I nor anyone reviewing this code would have predicted.

Let her use it. Then come back here.
