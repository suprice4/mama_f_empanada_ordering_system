# Deploying to Vercel + Supabase

The backend is finished and verified, but it has only ever run on localhost.
The point of this step is not the frontend — it is that **Telegram has never
actually called the webhook**. Everything verified so far used faked updates
POSTed at localhost, because Telegram cannot reach a private machine. A public
HTTPS URL is the one thing that closes that gap, and it also means your mother
can run the shop from her phone before any UI exists.

## What had to change first

Two things would have failed the build. Both are fixed; this is the why.

**1. The Prisma client is generated code and is gitignored** (`/lib/generated/prisma`).
Vercel clones the repo and runs `npm install`, so without a hook that directory
simply does not exist and the build fails on a missing module. `package.json`
now has:

```json
"postinstall": "prisma generate"
```

**2. `DIRECT_URL` is required at build time**, even though only migrations and
Prisma Studio use it. `prisma.config.ts` calls `env("DIRECT_URL")` when the
config loads, and `prisma generate` loads the config. Without it the build dies
with `PrismaConfigEnvError: Cannot resolve environment variable: DIRECT_URL`,
an error that names the config file and not the missing variable. Set it in
Vercel even though nothing serves traffic with it.

A third thing was a runtime hazard rather than a build failure: `lib/prisma.ts`
imported `dotenv/config`, which made runtime code depend on a **devDependency**.
That works locally and on the build machine, then 500s if devDependencies are
ever pruned from the deployed bundle. Next.js loads `.env` by itself and every
script in `scripts/` loads dotenv as its own first import, so the import was
removed.

## 1. Environment variables

In Vercel: **Project → Settings → Environment Variables**. Add every one of
these to *Production* (and Preview, if you want preview deploys to work).

| Variable | Needed at | Notes |
| --- | --- | --- |
| `DATABASE_URL` | runtime | Pooled, **port 6543**. Serverless opens many short connections; the pooler is what keeps that from exhausting Postgres. |
| `DIRECT_URL` | **build** | Port 5432. See above — the build fails without it. |
| `NEXT_PUBLIC_SUPABASE_URL` | **build** | Bare project URL, no `/rest/v1`. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | **build** | Anon/publishable key only. Never `service_role`. |
| `ADMIN_EMAILS` | runtime | Empty means nobody is an admin and protected routes fail closed. |
| `RATE_LIMIT_SALT` | runtime | Same value as local is fine; changing it just resets the buckets. |
| `TELEGRAM_BOT_TOKEN` | runtime | |
| `TELEGRAM_ADMIN_CHAT_ID` | runtime | |
| `TELEGRAM_WEBHOOK_SECRET` | runtime | |

Do **not** set `ADMIN_TEST_EMAIL` / `ADMIN_TEST_PASSWORD` in Vercel. They exist
only so `scripts/admin-login.ts` can avoid putting a password in your shell
history locally.

> `NEXT_PUBLIC_*` values are **inlined into the bundle at build time**, not read
> at runtime. Changing one in the dashboard does nothing until you redeploy.
> This catches everyone once.

## 2. Region

Your database is in `ap-southeast-1` (Singapore). Set the Vercel function
region to match: **Project → Settings → Functions → Region → Singapore**. The
default is US East, which puts a round trip across the Pacific on *every*
database query, and the order-creation path does several inside one
transaction while holding a row lock.

## 3. Deploy

```bash
npm i -g vercel
vercel login
vercel link
vercel --prod
```

Or connect the GitHub repo in the Vercel dashboard and let it build on push.

Verify it came up, substituting your real host:

```bash
curl https://YOUR_APP_HERE.vercel.app/api/products
curl https://YOUR_APP_HERE.vercel.app/api/time-slots
```

Both should return `{"success":true,...}`. If they return a 500, check the
Vercel function logs: the usual causes are a missing env var, or Supabase
having auto-paused.

## 4. Migrations

Migrations are **not** applied by the build. Nothing in the deploy pipeline
touches the schema, deliberately — a build that silently migrates production is
a bad surprise. Apply them yourself, from your machine, against the same
`DIRECT_URL`:

```bash
npx prisma migrate deploy
```

Right now local and production are the *same Supabase project*, so the schema is
already current and this is a no-op. See the warning below.

## 5. Point Telegram at the deployment

This is the actual goal of the step.

```bash
npx tsx scripts/telegram-setup.ts set-webhook https://YOUR_APP_HERE.vercel.app/api/telegram/webhook
npx tsx scripts/telegram-setup.ts info
```

`set-webhook` sends `TELEGRAM_WEBHOOK_SECRET` along, so Telegram starts
including the `X-Telegram-Bot-Api-Secret-Token` header. In `info`, confirm the
URL is right and `last_error_message` is absent.

Then prove it end to end:

1. Create a future time slot: `npx tsx scripts/create-timeslot.ts`
2. Place a real order against the deployed API (see `manual-tests/order-api.md`,
   swapping localhost for the Vercel host).
3. The message should arrive in Telegram within a second or two.
4. **Press a button.** Until this works, the webhook is still unproven.
5. Confirm the order moved: `curl https://YOUR_APP_HERE.vercel.app/api/orders/track/MFE-000045`

If the message arrives but buttons do nothing, it is almost always the secret:
the value in Vercel must be the same one `set-webhook` was run with. A mismatch
is a 401, and Telegram shows it under `last_error_message` in `info`.

> A bot has either a webhook or `getUpdates`, never both.
> `scripts/telegram-setup.ts chat-id` uses `getUpdates` and will stop working
> once the webhook is registered. `delete-webhook` first if you need it.

## Two things to decide

**Production and development share one database.** Every test order you place
locally lands in the same tables a real customer's order would, and
`scripts/cleanup-test-data.ts` deletes by order number from that same table.
Until you split them, treat every local script run as touching production.
The next section is how to split them.

**Decision, Dec 9 2026: not splitting yet, deliberately.** The shop is not
taking customer orders — there is no checkout page and nobody has the URL — so
two projects would protect data that does not exist. The trigger for doing it
is the checkout page going live to real customers. See the README's "Known
limitation" section.

**The free tier auto-pauses after about a week of inactivity.** For a learning
project that is a non-issue — you wake it from the dashboard. For a shop taking
real orders it means the site is down until someone notices, and the symptom is
the `ENOTFOUND ... tenant or user not found` error that `CLAUDE.md` warns about
first. Paid Supabase, or a cron ping, are the two ways out.

## Splitting dev and production databases

Worth doing before the shop takes a real order, and awkward afterwards: once
real orders exist you cannot casually reset the database, and the verification
scripts in `scripts/` all write real rows.

The shape to aim for is one Supabase project per environment, with the split
living entirely in environment variables — no code changes, no branching on
`NODE_ENV`:

| | `.env` on your machine | Vercel Production |
| --- | --- | --- |
| `DATABASE_URL` / `DIRECT_URL` | dev project | **prod project** |
| `NEXT_PUBLIC_SUPABASE_URL` / `_ANON_KEY` | dev project | **prod project** |
| `TELEGRAM_BOT_TOKEN` | a second test bot | the real bot |

**1. Create the project.** Supabase dashboard → New project. Put it in
`ap-southeast-1`, the same region as before, and keep the database password
somewhere safe — Supabase shows it once.

**2. Create the schema.** Migrations are a deliberate manual step, so point
`DIRECT_URL` at the new project and run them. Do this in one shell so you do
not leave your `.env` pointing somewhere surprising:

```bash
DIRECT_URL="postgresql://postgres.NEW_REF:PASSWORD@aws-1-ap-southeast-1.pooler.supabase.com:5432/postgres" npx prisma migrate deploy
```

Expect every migration to apply, not "already applied" — a fresh database has
no `_prisma_migrations` table.

**3. Seed it.** A new database has no products, categories or time slots, so
the menu is empty and orders cannot be placed. Use `scripts/seed.ts`:

```
npx tsx scripts/seed.ts                     # dry run, changes nothing
npx tsx scripts/seed.ts --apply             # production
npx tsx scripts/seed.ts --apply --fixtures  # dev, adds rows that exist to be filtered out
```

It is idempotent — every write is an upsert on a unique key — and `update` is
`{}`, so re-running never reverts a price or availability changed through the
admin routes. It never touches Order, Payment, PaymentAttempt or OrderCounter.

Confirm the prices in `PRODUCTS` before seeding a database that will take real
money: they are copied from the database as it was, not authoritative.

Remember that Prisma Studio writes empty-string UUIDs, so insert through a
script — that row had to be cleaned out of the dev database once already.

**4. Create the admin user.** Supabase Auth users do not carry over: the new
project has its own user table. Add your admin email under
**Authentication → Users**, with *Auto Confirm User* ticked (an unconfirmed
user is refused login with a misleading "invalid credentials"), then check the
token works against the deployment:

```bash
npx tsx scripts/admin-whoami.ts
```

**5. Use a second Telegram bot for development.** Otherwise local test orders
and real customer orders arrive in the same chat with the same buttons, and
pressing one hits whichever database that deployment points at. A throwaway bot
from @BotFather in your `.env`, the real bot in Vercel only.

**6. Point Vercel at the new project** and redeploy. `NEXT_PUBLIC_*` values are
inlined at build time, so a redeploy is required, not just a variable change.

A thing to know rather than fix: order numbers restart at `MFE-000001` in the
new database, because `OrderCounter` lives in the database. That is correct —
they only have to be unique within one shop — but it means dev and prod will
hand out the same numbers, so never identify an order by number alone when you
have both open.

## Rolling back

Vercel keeps every deployment. **Deployments → pick the previous one →
Promote to Production.** No rebuild, and it is quicker than diagnosing under
pressure. Note that a rollback does *not* undo a database migration, which is
the other reason migrations are a separate, deliberate step.
