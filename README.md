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

The whole customer path works and is deployed: menu, cart, checkout, GCash
payment, and order tracking. My mother confirms GCash payments and marks items
sold out from Telegram, which is her admin screen — there is no web dashboard
and that is on purpose.

Nobody outside the family has placed an order yet. What is deliberately not
built, and what could be built next, is in [`docs/roadmap.md`](docs/roadmap.md).

Live: <https://mama-f-empanada-ordering-system.vercel.app>

## Known limitation: one database for both environments

**Development and production share a single Supabase project.** Local scripts,
including the verification scripts in `scripts/`, read and write the same tables
the deployed app uses.

This was a deliberate decision while there was nothing to protect: every order
in the database was placed by me, with `curl` or through the form. **That
premise has now expired** — the checkout page is live, so the next order could
be a stranger's, and local script runs would be writing beside it.

What that means while it stands:

- Treat every local script run as touching production.
- `POST /api/orders` is public and rate-limited, so a stranger who found the URL
  could place a real order. Nothing links to it and there is no UI for it.
- The verification scripts create and delete their own test data, so they do not
  depend on or damage anything else in the tables.

**This is now overdue rather than deferred.** The runbook is already written:
[`docs/deploy.md`](docs/deploy.md), "Splitting dev and production databases".
`scripts/seed.ts` exists so a new database can be made usable in one command.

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