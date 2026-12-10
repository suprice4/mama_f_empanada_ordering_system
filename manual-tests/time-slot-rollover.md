# Time-slot rollover — manual test

The job that keeps the shop from going silently dead.

Without it, the seeded slots run out and checkout says "There are no
available times right now" forever: no error, no alert, no order. Before
this job the runway was 6 days.

- Service: `timeSlotService.ensureRollingWindow` (`services/time-slot.service.ts`)
- Route: `POST /api/cron/time-slots` (GET too, because Vercel Cron sends GET)
- Schedule: `vercel.json`, `0 17 * * *` = 1:00 AM Manila, daily
- Hours: `lib/shop-hours.ts` (shared with `scripts/seed.ts`)

## Automated first

```
npx tsx scripts/verify-rollover.ts
```

14 assertions: it opens two weeks, a second run creates nothing, a slot
switched off by hand stays off, `countBookable` agrees with the public list,
and a healthy run with nothing to do sends no Telegram message. Run this
before the manual steps — it covers the logic, the steps below cover the
wiring.

To see the two Telegram messages for real (both carry made-up numbers):

```
npx tsx scripts/verify-rollover.ts --notify
```

## Setup

`.env` needs `CRON_SECRET`. Generate one:

```
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Then `npm run dev`.

## 1. No secret in the request -> 401

```
curl -i -X POST http://localhost:3000/api/cron/time-slots
```

Expect `401` and `"code": "UNAUTHORIZED"`. Nothing is created.

## 2. Wrong secret -> 401

```
curl -i -X POST http://localhost:3000/api/cron/time-slots -H "Authorization: Bearer wrong"
```

Expect `401`.

## 3. Correct secret -> 200 and a report

Replace `YOUR_SECRET` with the value from `.env`:

```
curl -s -X POST http://localhost:3000/api/cron/time-slots -H "Authorization: Bearer YOUR_SECRET"
```

Expect `{"success":true,"data":{"created":N,"existing":M,"bookable":B,"runwayDays":13.9,"lastSlotAt":"...","healthy":true,"notified":true,"createdWindows":[...]}}`.
On a freshly seeded database `created` is around 16; on a database already
rolled over today it is `0`.

## 4. Run it again -> created 0

Same command. `created` must be `0` and `bookable` must be the same number.
This is the assertion that matters: the job runs every day forever, so
"nothing happens" is the normal outcome.

## 5. It does not undo her decisions

In Prisma Studio (viewing only), find a future slot and note its
`isAvailable`. Switch it off through the API:

```
curl -s -X PATCH http://localhost:3000/api/time-slots/SLOT_ID/availability -H "Content-Type: application/json" -H "Authorization: Bearer ADMIN_TOKEN" -d "{\"isAvailable\":false}"
```

Re-run step 3, then re-read the slot. It must still be `isAvailable:
false`. If the job ever "repaired" it, the shop would take orders on a day
she is not baking.

## 6. The customer actually sees them

```
curl -s http://localhost:3000/api/time-slots
```

The `total` must equal the `bookable` from step 3, and the last
`startTime` should be about 14 days out. Then open
`http://localhost:3000/checkout` with something in the cart and confirm the
time-slot dropdown is populated.

## 7. On Vercel

- `CRON_SECRET` must be set in the Vercel project's environment variables.
  Vercel injects the same value into its own cron requests automatically.
- After deploying, Vercel Project -> Cron Jobs lists the schedule. Hit
  "Run" once and check the function log for the `[cron/time-slots]` line.
- Free tier runs cron jobs once a day, which is exactly what this needs:
  the window is two weeks, so even several missed days are harmless.

## 8. What it tells her, and when

The job now reports through Telegram instead of only the Vercel log. The
rule is in `notificationService.notifyRollover`:

| run | message |
| --- | --- |
| slots created, runway healthy | one quiet line: "2 new slot(s). Customers can now book up to Thu, 25 Dec." |
| runway below `LOW_RUNWAY_DAYS` (7) | an alarm, every run until it is fixed |
| nothing created, runway healthy | nothing at all |

The third row is the important one. The job runs every night and usually
has nothing to say; a message each morning would be noise in the chat she
also uses to run the shop, and noise is how a real alert gets ignored.

To see the alarm fire for real, switch off enough future slots that fewer
than 7 days remain (through `PATCH /api/time-slots/:id/availability`), run
step 3, and then switch them back on. Easier: `--notify` above, which sends
both messages with made-up numbers.

A failed notification never fails the job — the slots are already created,
and a 500 would make Vercel report a broken cron for a run that worked.

## Known gaps

- **A cron that never fires cannot alert anyone.** This catches a job that
  runs and fails, not one that stopped being scheduled. The runway number in
  the quiet line is the real signal: if it stops moving forward, something
  upstream of this code is broken. A proper fix is an external pinger
  (cron-job.org, UptimeRobot) hitting `/api/cron/time-slots` with the
  secret, so the alert comes from outside the thing being watched.
- The hours are fixed in `lib/shop-hours.ts`. She cannot change opening
  times herself; that needs a deploy.
