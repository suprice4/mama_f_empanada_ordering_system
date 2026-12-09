# Mama F Empanada Ordering System

A modern online ordering system built for Mama F Empanada.

## Tech Stack

- Next.js
- React
- TypeScript
- Prisma
- PostgreSQL (Supabase)
- Tailwind CSS
- Vercel

## Status

🚧 Currently under development. The backend is complete and deployed; the
customer-facing pages are being built (menu and cart are done, checkout is next).

Live: <https://mama-f-empanada-ordering-system.vercel.app>

## Known limitation: one database for both environments

**Development and production share a single Supabase project.** Local scripts,
including the verification scripts in `scripts/`, read and write the same tables
the deployed app uses.

This is a deliberate decision, not an oversight. The shop is not taking customer
orders yet — there is no checkout page, nobody has been given the URL, and every
order in the database so far was placed by me with `curl`. Running two Supabase
projects to protect data that does not exist yet is work for no benefit.

What that means while it stands:

- Treat every local script run as touching production.
- `POST /api/orders` is public and rate-limited, so a stranger who found the URL
  could place a real order. Nothing links to it and there is no UI for it.
- The verification scripts create and delete their own test data, so they do not
  depend on or damage anything else in the tables.

**This must change before the shop takes a real customer order.** The runbook is
already written: [`docs/deploy.md`](docs/deploy.md), "Splitting dev and
production databases". `scripts/seed.ts` exists so a new database can be made
usable in one command. The trigger for doing it is the checkout page going live
to actual customers, not any particular date.

## Scripts

Verification scripts live in `scripts/` and are the regression net — run them
before and after any change. They create their own test data and clean up after
themselves.

```
npx tsx scripts/seed.ts            # dry run; --apply to write, --fixtures for dev rows
npx tsx scripts/verify-menu.ts
npx tsx scripts/verify-cart.ts
```

Supabase's free tier auto-pauses after about a week of inactivity. On any
database connection error, check that first — the symptom is
`ENOTFOUND ... tenant or user not found`.