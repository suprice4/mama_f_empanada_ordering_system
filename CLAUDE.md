# Mama F Empanada Ordering System

A real ordering system for my mother's made-to-order empanada business, replacing
Messenger, phone calls, and manual GCash checks. Also my portfolio project and how
I'm learning Next.js + TypeScript + Prisma coming from Spring Boot.

**I want to learn, not just get code.** Work in small steps. After each step, explain
in a few sentences what each new or changed file does and why, and tell me the exact
command to verify it before we commit.

## Stack
- Next.js 16 (App Router), React 19, TypeScript, Tailwind 4
- Backend: Next.js Route Handlers in this same codebase
- Prisma 7 with `@prisma/adapter-pg`; client generated to `lib/generated/prisma`
- PostgreSQL on Supabase free tier. **It auto-pauses on inactivity: on any DB
  connection error, check that first.**
- `DATABASE_URL` (pooled, port 6543) for runtime; `DIRECT_URL` (port 5432) for
  migrations and Studio, via `prisma.config.ts`
- Zod v4 (`{ error: "..." }` syntax)
- Planned deploy: Vercel + Supabase

## Business rules
- Sells by the box only. Each box size is its own Product. No variants in V1.
- No inventory in V1 (made to order). Products have an `isAvailable` toggle.
- Payment: COD or GCash. GCash: customer pays via QR, enters a reference number,
  optionally uploads a screenshot. My mother verifies, then the order is confirmed.
  There is no payment gateway.
- No customer accounts. Checkout takes name, phone, address (delivery only),
  PICKUP/DELIVERY, time slot, payment method.
- Time slots have `maxOrders` to prevent overbooking.
- Customer-facing order number `MFE-000001`; UUIDs stay internal.
- Telegram bot notifies my mother of new orders with all details, and is where she
  **verifies or rejects GCash payments** (inline buttons). It is effectively her
  main admin screen.
- Soft delete (`isArchived`) for Category and Product. Orders are never deleted;
  they become CANCELLED.

## Architecture (settled, don't change without asking)
- Route Handler → Service → Repository → Prisma (like Controller → Service →
  Repository → JPA).
- Repositories: pure data access, return raw Prisma types.
- Services: business logic, Zod validation, custom errors, response shaping. They
  re-validate with Zod even if the route already did.
- Routes: parse input, call the service, return via `successResponse` /
  `handleApiError` (`lib/api-response.ts`, `lib/errors.ts`).
- Horizontal folders: `app/ components/ lib/ repositories/ services/ validations/
  prisma/ scripts/ manual-tests/`.
- File naming: `<entity>.<layer>.ts`, singular (`product.validation.ts`).
- Envelope: `{ success: true, data }` / `{ success: false, error: { message, code } }`.
- Pagination always at DB level (skip/take + concurrent count), never in memory.
- Soft delete is idempotent. Archived records 404 on direct fetch but can be updated.
- Money: Decimal in DB, converted with `toNumber` at the service response boundary.
  `round2` only for multi-item sums. Totals always computed server-side.
- Zod schemas with transforms export types via `z.input`, not `z.infer`.
- Order status: PENDING, AWAITING_PAYMENT_VERIFICATION, CONFIRMED, PREPARING,
  READY_FOR_PICKUP, OUT_FOR_DELIVERY, COMPLETED, CANCELLED.
- Order creation locks the TimeSlot row (`SELECT ... FOR UPDATE`) inside a
  transaction before counting. Keep that.

## Working conventions
- Conventional Commits, one atomic commit per feature. Don't commit for me unless I
  ask; show me the message you'd use.
- Every feature gets a manual test doc in `manual-tests/<entity>-api.md`.
- I'm on Windows: curl commands must be one line (no `\` continuations).
- Prisma Studio inserts empty-string UUIDs: use Prisma Client scripts in `scripts/`
  for inserts, Studio only for viewing.
- Run `npx tsc --noEmit` before saying a step is done.
