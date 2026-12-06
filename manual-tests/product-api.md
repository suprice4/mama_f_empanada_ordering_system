# Product API — Manual Test Checklist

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

Prerequisites:
- Dev server running: `npm run dev`
- A valid category id from your DB (Prisma Studio → Category table)
- Replace `CATEGORY_ID_HERE` and `PRODUCT_ID_HERE` below with real values as you go

---

## 1. Create product — valid categoryId (expect 201)

```bash
curl -X POST http://localhost:3000/api/products -H "Authorization: Bearer ADMIN_TOKEN_HERE" -H "Content-Type: application/json" -d "{\"categoryId\":\"CATEGORY_ID_HERE\",\"name\":\"Beef Empanada\",\"price\":\"55.00\"}"
```

Expected: `201`, `{"success":true,"data":{...,"name":"Beef Empanada","price":55,...}}` — note `price` comes back as a **number** (55), not the string you sent ("55.00") — that's the Zod transform working.

---

## 2. Create product — nonexistent categoryId (expect 404)

```bash
curl -X POST http://localhost:3000/api/products -H "Authorization: Bearer ADMIN_TOKEN_HERE" -H "Content-Type: application/json" -d "{\"categoryId\":\"00000000-0000-0000-0000-000000000000\",\"name\":\"Ghost Empanada\",\"price\":\"10.00\"}"
```

Expected: `404`, `{"success":false,"error":{"message":"Category not found",...}}`

---

## 3. Create product — validation failure, missing name (expect 400)

```bash
curl -X POST http://localhost:3000/api/products -H "Authorization: Bearer ADMIN_TOKEN_HERE" -H "Content-Type: application/json" -d "{\"categoryId\":\"CATEGORY_ID_HERE\",\"price\":\"10.00\"}"
```

Expected: `400`, error mentions `name` is required.

---

## 4. Create product — validation failure, invalid price (expect 400)

```bash
curl -X POST http://localhost:3000/api/products -H "Authorization: Bearer ADMIN_TOKEN_HERE" -H "Content-Type: application/json" -d "{\"categoryId\":\"CATEGORY_ID_HERE\",\"name\":\"Bad Price Empanada\",\"price\":\"free\"}"
```

Expected: `400` — price fails the `^\d+(\.\d{1,2})?$` regex.

Also try a price with too many decimals to confirm the regex boundary:

```bash
curl -X POST http://localhost:3000/api/products -H "Authorization: Bearer ADMIN_TOKEN_HERE" -H "Content-Type: application/json" -d "{\"categoryId\":\"CATEGORY_ID_HERE\",\"name\":\"Too Many Decimals\",\"price\":\"10.999\"}"
```

Expected: `400`.

---

## 5. Get product by id — nonexistent id (expect 404)

```bash
curl http://localhost:3000/api/products/00000000-0000-0000-0000-000000000000
```

Expected: `404`, `"Product not found"`.

---

## 6. Get product by id — valid id (expect 200)

```bash
curl http://localhost:3000/api/products/PRODUCT_ID_HERE
```

Expected: `200`, full product object including nested `category`.

---

## 7. Toggle availability (expect 200)

```bash
curl -X PATCH http://localhost:3000/api/products/PRODUCT_ID_HERE/availability -H "Authorization: Bearer ADMIN_TOKEN_HERE" -H "Content-Type: application/json" -d "{\"isAvailable\":false}"
```

Expected: `200`, `data.isAvailable` is now `false`.

Toggle it back:

```bash
curl -X PATCH http://localhost:3000/api/products/PRODUCT_ID_HERE/availability -H "Authorization: Bearer ADMIN_TOKEN_HERE" -H "Content-Type: application/json" -d "{\"isAvailable\":true}"
```

**Also try an invalid body** (expect 400 — proves the availability route rejects unrelated fields / wrong types):

```bash
curl -X PATCH http://localhost:3000/api/products/PRODUCT_ID_HERE/availability -H "Authorization: Bearer ADMIN_TOKEN_HERE" -H "Content-Type: application/json" -d "{\"isAvailable\":\"yes\"}"
```

Expected: `400` — `"yes"` is a string, not a boolean.

---

## 8. Archive product (expect 200, then excluded from default list)

```bash
curl -X DELETE http://localhost:3000/api/products/PRODUCT_ID_HERE -H "Authorization: Bearer ADMIN_TOKEN_HERE"
```

Expected: `200`, `data.isArchived` is now `true`.

Confirm idempotency — archiving again should still succeed, not error:

```bash
curl -X DELETE http://localhost:3000/api/products/PRODUCT_ID_HERE -H "Authorization: Bearer ADMIN_TOKEN_HERE"
```

Expected: `200` again (not a 404 or 409).

---

## 9. Confirm archived/unavailable excluded from default list

```bash
curl http://localhost:3000/api/products
```

Expected: the archived product from step 8 (and any product currently set `isAvailable:false`) should **not** appear in `data`, and `pagination.total` should reflect only active+available products.

Then confirm the opt-in flags bring it back:

```bash
curl "http://localhost:3000/api/products?includeArchived=true&includeUnavailable=true" -H "Authorization: Bearer ADMIN_TOKEN_HERE"
```

Expected: the archived/unavailable product reappears, and `pagination.total` increases accordingly.

---

## 10. Pagination — correct totals

```bash
curl "http://localhost:3000/api/products?page=1&limit=1"
```

Expected: `data` has exactly 1 item, `pagination.total` reflects the full count (not 1), `pagination.totalPages` = `Math.ceil(total / 1)`.

```bash
curl "http://localhost:3000/api/products?page=2&limit=1"
```

Expected: a **different** product than page 1 returned (proves DB-level `skip`, not in-memory slicing — this is the exact bug Task 2 fixed).

---

## 11. categoryId filter

```bash
curl "http://localhost:3000/api/products?categoryId=CATEGORY_ID_HERE"
```

Expected: only products belonging to that category, `pagination.total` matching that subset's count.

**Known gap:** as of this session, this project only has one category, so this test cannot currently prove the filter *excludes* non-matching rows — it can only confirm it doesn't error and returns the (only) matching set. Create a second category with at least one product to make this test conclusive; then a second category's id should return `total=0` if no products belong to it.