# TimeSlot API — Manual Test Checklist

> **Windows note:** placeholders below are written `SLOT_ID_HERE`, not
> `<SLOT_ID>`, on purpose. In `cmd.exe` the `<` and `>` characters are
> redirection operators, so a bracketed placeholder fails with
> "The system cannot find the file specified" before curl ever runs.
> Replace each `*_HERE` with a real value.


Prerequisites:
- Dev server running: `npm run dev`
- Supabase project awake (free tier auto-pauses — on any DB error, check that first)
- Replace `SLOT_ID_HERE` below with a real id as you go

All datetimes **must** carry an explicit `Z` or numeric offset. A bare
`2026-12-20T14:00:00` is rejected on purpose: without an offset its meaning
depends on whichever machine parses it.

Dates below assume "today" is around Dec 2026. If you run this later, bump the
dates so the slots are still in the future — several checks depend on that.

Need a future timestamp quickly?

```bash
node -e "const t=Date.now()+9*864e5;console.log(new Date(t).toISOString(), new Date(t+36e5).toISOString())"
```

---

## Getting an admin token

Every write route and every admin-only read below needs a bearer token. Get
one with your own admin account (the email must be in `ADMIN_EMAILS`):

```bash
npx tsx scripts/admin-login.ts you@example.com "your-password"
```

Paste the printed token in place of `ADMIN_TOKEN_HERE`. On Windows you can
keep it in a variable instead, so it is typed once:

```bash
set TOKEN=paste-the-token-here
curl -H "Authorization: Bearer %TOKEN%" http://localhost:3000/api/time-slots
```

Without a token these return `401`; with a token whose email is not in
`ADMIN_EMAILS`, `403`. See `auth-api.md` for those cases in full.

---

## 1. Create slot — valid (expect 201)

```bash
curl -X POST http://localhost:3000/api/time-slots -H "Authorization: Bearer ADMIN_TOKEN_HERE" -H "Content-Type: application/json" -d "{\"startTime\":\"2026-12-20T06:00:00Z\",\"endTime\":\"2026-12-20T07:00:00Z\",\"maxOrders\":5}"
```

Expected: `201`, `{"success":true,"data":{...,"maxOrders":5,"isAvailable":true,"displayOrder":0}}`.
Copy the returned `id` — that's your `SLOT_ID_HERE`.

Also accepts a PH offset instead of `Z`:

```bash
curl -X POST http://localhost:3000/api/time-slots -H "Authorization: Bearer ADMIN_TOKEN_HERE" -H "Content-Type: application/json" -d "{\"startTime\":\"2026-12-21T14:00:00+08:00\",\"endTime\":\"2026-12-21T15:00:00+08:00\",\"maxOrders\":3}"
```

Expected: `201`, and `startTime` comes back normalized to UTC (`2026-12-21T06:00:00.000Z`).

---

## 2. Create slot — duplicate window (expect 409)

Re-run the first command from step 1 verbatim.

Expected: `409`, `{"success":false,"error":{"message":"A time slot for 2026-12-20T06:00:00.000Z - 2026-12-20T07:00:00.000Z already exists","code":"CONFLICT"}}`

This is the service's pre-check in front of the `@@unique([startTime, endTime])`
constraint. The constraint is still the real guard against a concurrent
duplicate; the pre-check exists only to give a message that names the window.

---

## 3. Create slot — endTime not after startTime (expect 400)

```bash
curl -X POST http://localhost:3000/api/time-slots -H "Authorization: Bearer ADMIN_TOKEN_HERE" -H "Content-Type: application/json" -d "{\"startTime\":\"2026-12-22T07:00:00Z\",\"endTime\":\"2026-12-22T06:00:00Z\",\"maxOrders\":5}"
```

Expected: `400`, `endTime: endTime must be after startTime`

Equal times are also rejected (the window must have real duration):

```bash
curl -X POST http://localhost:3000/api/time-slots -H "Authorization: Bearer ADMIN_TOKEN_HERE" -H "Content-Type: application/json" -d "{\"startTime\":\"2026-12-22T06:00:00Z\",\"endTime\":\"2026-12-22T06:00:00Z\",\"maxOrders\":5}"
```

Expected: `400`, same message.

---

## 4. Create slot — maxOrders below 1 (expect 400)

```bash
curl -X POST http://localhost:3000/api/time-slots -H "Authorization: Bearer ADMIN_TOKEN_HERE" -H "Content-Type: application/json" -d "{\"startTime\":\"2026-12-23T06:00:00Z\",\"endTime\":\"2026-12-23T07:00:00Z\",\"maxOrders\":0}"
```

Expected: `400`, `maxOrders: maxOrders must be at least 1`

Non-integers too:

```bash
curl -X POST http://localhost:3000/api/time-slots -H "Authorization: Bearer ADMIN_TOKEN_HERE" -H "Content-Type: application/json" -d "{\"startTime\":\"2026-12-23T06:00:00Z\",\"endTime\":\"2026-12-23T07:00:00Z\",\"maxOrders\":2.5}"
```

Expected: `400`, `maxOrders: maxOrders must be an integer`

---

## 5. Create slot — datetime without offset (expect 400)

```bash
curl -X POST http://localhost:3000/api/time-slots -H "Authorization: Bearer ADMIN_TOKEN_HERE" -H "Content-Type: application/json" -d "{\"startTime\":\"2026-12-20T14:00:00\",\"endTime\":\"2026-12-20T15:00:00\",\"maxOrders\":5}"
```

Expected: `400`, both fields reporting
`Must be an ISO-8601 datetime with a UTC Z or offset, e.g. 2026-12-07T14:00:00+08:00`

---

## 6. Create slot — malformed JSON (expect 400)

```bash
curl -X POST http://localhost:3000/api/time-slots -H "Authorization: Bearer ADMIN_TOKEN_HERE" -H "Content-Type: application/json" -d "{\"maxOrders\":5,}"
```

Expected: `400`, `{"success":false,"error":{"message":"Invalid JSON in request body","code":"VALIDATION_ERROR"}}`

---

## 7. Public list — future AND available only (expect 200)

```bash
curl http://localhost:3000/api/time-slots
```

Expected: `200`. Only slots whose `startTime` is still in the future **and**
whose `isAvailable` is `true`. Past slots and switched-off slots are absent.
Ordered by `displayOrder` then `startTime`. Includes a `pagination` block:
`{"page":1,"limit":20,"total":N,"totalPages":M}`.

---

## 8. Admin list — include past and unavailable (expect 200)

```bash
curl "http://localhost:3000/api/time-slots?includePast=true&includeUnavailable=true" -H "Authorization: Bearer ADMIN_TOKEN_HERE"
```

Expected: `200`, a higher `total` than step 7 — past slots now included.

Each flag works alone:

```bash
curl "http://localhost:3000/api/time-slots?includePast=true" -H "Authorization: Bearer ADMIN_TOKEN_HERE"
curl "http://localhost:3000/api/time-slots?includeUnavailable=true" -H "Authorization: Bearer ADMIN_TOKEN_HERE"
```

> TODO(task 5): both flags must become admin-only once auth exists. Today any
> caller can pass them, which is why this is listed as an admin view by
> convention only.

---

## 9. Pagination is done at the DB level (expect 200)

```bash
curl "http://localhost:3000/api/time-slots?includePast=true&includeUnavailable=true&page=1&limit=1" -H "Authorization: Bearer ADMIN_TOKEN_HERE"
curl "http://localhost:3000/api/time-slots?includePast=true&includeUnavailable=true&page=2&limit=1" -H "Authorization: Bearer ADMIN_TOKEN_HERE"
```

Expected: one row each, and **different** rows. `total` is the full count
either way; `totalPages` reflects `limit`.

---

## 10. Fetch by id (expect 200)

```bash
curl http://localhost:3000/api/time-slots/SLOT_ID_HERE -H "Authorization: Bearer ADMIN_TOKEN_HERE"
```

Expected: `200`, the single slot.

Note: unlike Product and Category, a **past or unavailable slot still returns
200 here**, not 404. TimeSlot has no `isArchived` — there is no soft-delete
state to hide, and an admin needs to read old slots.

---

## 11. Fetch by id — malformed uuid (expect 400)

```bash
curl http://localhost:3000/api/time-slots/not-a-uuid -H "Authorization: Bearer ADMIN_TOKEN_HERE"
```

Expected: `400`, `id: id must be a valid UUID`

---

## 12. Fetch by id — unknown uuid (expect 404)

```bash
curl http://localhost:3000/api/time-slots/00000000-0000-0000-0000-000000000000 -H "Authorization: Bearer ADMIN_TOKEN_HERE"
```

Expected: `404`, `Time slot with id "00000000-..." not found`

---

## 13. Update — one field, window untouched (expect 200)

```bash
curl -X PATCH http://localhost:3000/api/time-slots/SLOT_ID_HERE -H "Authorization: Bearer ADMIN_TOKEN_HERE" -H "Content-Type: application/json" -d "{\"maxOrders\":12}"
```

Expected: `200`, `maxOrders` now 12, `updatedAt` bumped.

This case matters: the window did not move, so the service must **not** report
a conflict against the slot's own row. A 409 here is a bug.

---

## 14. Update — endTime alone, before the stored startTime (expect 400)

```bash
curl -X PATCH http://localhost:3000/api/time-slots/SLOT_ID_HERE -H "Authorization: Bearer ADMIN_TOKEN_HERE" -H "Content-Type: application/json" -d "{\"endTime\":\"2026-12-20T05:00:00Z\"}"
```

Expected: `400`, `endTime must be after startTime` with code `VALIDATION_ERROR`.

The schema can't catch this — only one end was sent, so there is nothing to
compare against in the body. The **service** resolves the missing end from the
stored row and re-checks. Without that, a one-field PATCH could invert a
window that customers have already booked.

---

## 15. Update — empty body (expect 400)

```bash
curl -X PATCH http://localhost:3000/api/time-slots/SLOT_ID_HERE -H "Authorization: Bearer ADMIN_TOKEN_HERE" -H "Content-Type: application/json" -d "{}"
```

Expected: `400`, `value: At least one field must be provided`

---

## 16. Update — move onto another slot's window (expect 409)

Using the window you created in step 1's second command:

```bash
curl -X PATCH http://localhost:3000/api/time-slots/SLOT_ID_HERE -H "Authorization: Bearer ADMIN_TOKEN_HERE" -H "Content-Type: application/json" -d "{\"startTime\":\"2026-12-21T06:00:00Z\",\"endTime\":\"2026-12-21T07:00:00Z\"}"
```

Expected: `409`, `A time slot for ... already exists`

---

## 17. Availability switch — turn off (expect 200)

```bash
curl -X PATCH http://localhost:3000/api/time-slots/SLOT_ID_HERE/availability -H "Authorization: Bearer ADMIN_TOKEN_HERE" -H "Content-Type: application/json" -d "{\"isAvailable\":false}"
```

Expected: `200`, `isAvailable` now `false`.

Then confirm it has left the public list but is still visible to admin:

```bash
curl http://localhost:3000/api/time-slots
curl "http://localhost:3000/api/time-slots?includeUnavailable=true" -H "Authorization: Bearer ADMIN_TOKEN_HERE"
```

This is the intended way to retire a slot — see step 19 for why deletion often
isn't available.

---

## 18. Availability switch — narrow surface

Non-boolean is rejected:

```bash
curl -X PATCH http://localhost:3000/api/time-slots/SLOT_ID_HERE/availability -H "Authorization: Bearer ADMIN_TOKEN_HERE" -H "Content-Type: application/json" -d "{\"isAvailable\":\"nope\"}"
```

Expected: `400`, `isAvailable: isAvailable must be a boolean`

Extra fields are **ignored**, not applied — this is the whole reason the route
exists separately from step 13:

```bash
curl -X PATCH http://localhost:3000/api/time-slots/SLOT_ID_HERE/availability -H "Authorization: Bearer ADMIN_TOKEN_HERE" -H "Content-Type: application/json" -d "{\"isAvailable\":true,\"maxOrders\":999,\"startTime\":\"2027-01-01T00:00:00Z\"}"
```

Expected: `200`, `isAvailable` flips to `true`, but `maxOrders` and `startTime`
are **unchanged**. The endpoint cannot move a booked window even if asked to.

Repeating the same value is fine (idempotent, no error).

---

## 19. Delete — slot that has orders (expect 409)

Pick a slot id that real orders reference (`GET /api/orders` shows `timeSlot`):

```bash
curl -X DELETE http://localhost:3000/api/time-slots/BOOKED_SLOT_ID_HERE -H "Authorization: Bearer ADMIN_TOKEN_HERE"
```

Expected: `409`,
`Cannot delete a time slot with N order(s). Set isAvailable to false to stop new bookings instead.`

Orders are never deleted and keep a `timeSlotId`, so removing a booked slot
would orphan order history. Confirm afterwards that the slot is still there:

```bash
curl "http://localhost:3000/api/time-slots?includePast=true&includeUnavailable=true" -H "Authorization: Bearer ADMIN_TOKEN_HERE"
```

---

## 20. Delete — unknown id (expect 404)

```bash
curl -X DELETE http://localhost:3000/api/time-slots/00000000-0000-0000-0000-000000000000 -H "Authorization: Bearer ADMIN_TOKEN_HERE"
```

Expected: `404`, `Time slot with id "00000000-..." not found`

---

## 21. Delete — slot with no orders (expect 200)

This is a **real hard delete**, unlike Product and Category which archive.

```bash
curl -X DELETE http://localhost:3000/api/time-slots/SLOT_ID_HERE -H "Authorization: Bearer ADMIN_TOKEN_HERE"
```

Expected: `200`, the deleted row echoed back.

Repeating it now returns `404` — the row is genuinely gone:

```bash
curl -X DELETE http://localhost:3000/api/time-slots/SLOT_ID_HERE -H "Authorization: Bearer ADMIN_TOKEN_HERE"
```

Use this to clean up the slots created in step 1.

---

## HTTP check for the deletes

Steps 19-21 are also covered end to end, including the auth guard and the real
status codes, by:

```bash
npx tsx scripts/verify-timeslot-delete-http.ts
```

The 401 cases run with no setup. For the 404/409/200 cases give it a token:

```bash
set ADMIN_TOKEN=paste-the-token-here
npx tsx scripts/verify-timeslot-delete-http.ts
```

It creates the slots it deletes, so it never destroys anything that was
already in the database, and it cleans up after itself even when a check
fails.

---

## Service-layer check

Most of the above is also covered end to end, without the HTTP layer, by:

```bash
npx tsx scripts/verify-timeslot-service.ts
```

It creates its own slots a week out, asserts every error case, and deletes
what it made.
