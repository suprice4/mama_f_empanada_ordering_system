# Order API — Manual Test Cases

Base URL: `http://localhost:3000/api/orders`

## 1. Create order — PICKUP (success)
```bash
curl -s -X POST http://localhost:3000/api/orders \
  -H "Content-Type: application/json" \
  -d '{
    "customerName": "Juan Dela Cruz",
    "customerPhone": "09171234567",
    "orderType": "PICKUP",
    "timeSlotId": "<VALID_TIMESLOT_ID>",
    "paymentMethod": "COD",
    "items": [{ "productId": "<VALID_PRODUCT_ID>", "quantity": 2 }]
  }' | jq
```
**Expected:** `200`/`201`, `success: true`, `data.orderNumber` present, `data.deliveryAddress` is `null`.

## 2. Create order — DELIVERY (success, deliveryAddress required)
```bash
curl -s -X POST http://localhost:3000/api/orders \
  -H "Content-Type: application/json" \
  -d '{
    "customerName": "Maria Santos",
    "customerPhone": "09181234567",
    "orderType": "DELIVERY",
    "deliveryAddress": "123 Mabini St, Mandaue City",
    "timeSlotId": "<VALID_TIMESLOT_ID>",
    "paymentMethod": "GCASH",
    "items": [{ "productId": "<VALID_PRODUCT_ID>", "quantity": 1 }]
  }' | jq
```
**Expected:** `success: true`, `data.deliveryAddress` matches what was sent.

## 3. Validation failure — DELIVERY without deliveryAddress
```bash
curl -s -X POST http://localhost:3000/api/orders \
  -H "Content-Type: application/json" \
  -d '{
    "customerName": "Maria Santos",
    "customerPhone": "09181234567",
    "orderType": "DELIVERY",
    "timeSlotId": "<VALID_TIMESLOT_ID>",
    "paymentMethod": "GCASH",
    "items": [{ "productId": "<VALID_PRODUCT_ID>", "quantity": 1 }]
  }' | jq
```
**Expected:** `400`, `success: false`, error references the missing `deliveryAddress` refine rule.

## 4. Validation failure — missing required fields
```bash
curl -s -X POST http://localhost:3000/api/orders \
  -H "Content-Type: application/json" \
  -d '{ "orderType": "PICKUP" }' | jq
```
**Expected:** `400`, `success: false`.

## 5. 404 — nonexistent timeSlotId
```bash
curl -s -X POST http://localhost:3000/api/orders \
  -H "Content-Type: application/json" \
  -d '{
    "customerName": "Test",
    "customerPhone": "09171234567",
    "orderType": "PICKUP",
    "timeSlotId": "00000000-0000-0000-0000-000000000000",
    "paymentMethod": "COD",
    "items": [{ "productId": "<VALID_PRODUCT_ID>", "quantity": 1 }]
  }' | jq
```
**Expected:** `404`, `error.message` = "Time slot not found".

## 6. 404 — nonexistent productId
```bash
curl -s -X POST http://localhost:3000/api/orders \
  -H "Content-Type: application/json" \
  -d '{
    "customerName": "Test",
    "customerPhone": "09171234567",
    "orderType": "PICKUP",
    "timeSlotId": "<VALID_TIMESLOT_ID>",
    "paymentMethod": "COD",
    "items": [{ "productId": "00000000-0000-0000-0000-000000000000", "quantity": 1 }]
  }' | jq
```
**Expected:** `404`.

## 7. Unavailable / archived product rejection
Set a product's `isAvailable` to `false` (or `isArchived` to `true`) via DB/admin, then repeat test #1 with that product's id.
**Expected:** `400` for unavailable (message: "Product X is currently unavailable"), `404` for archived.

## 8. Time-slot-at-capacity rejection (atomicity test)
1. Create a TimeSlot with `maxOrders: 1`.
2. Create one order against it (#1) — expect success.
3. Immediately create a second order against the same slot (#2) — expect `409`, `error.message` = "This time slot is fully booked".

Optional concurrency check: fire two POSTs at the same slot back-to-back with `&` in bash (near-simultaneous) and confirm exactly one succeeds:
```bash
curl -s -X POST http://localhost:3000/api/orders -H "Content-Type: application/json" -d '{...}' & \
curl -s -X POST http://localhost:3000/api/orders -H "Content-Type: application/json" -d '{...}' & \
wait
```

## 9. Fetch by id
```bash
curl -s http://localhost:3000/api/orders/<ORDER_ID> | jq
```
**Expected:** `success: true`, full order with `items`, `timeSlot`.

## 10. Fetch by order number
```bash
curl -s http://localhost:3000/api/orders/track/MFE-000123 | jq
```
**Expected:** same order as above.

## 11. List with filters and pagination
```bash
curl -s "http://localhost:3000/api/orders?page=1&limit=5&status=PENDING&orderType=PICKUP" | jq
```
**Expected:** `success: true`, `data.data` only contains PENDING/PICKUP orders, `data.pagination` (or equivalent) reflects page/limit/total.