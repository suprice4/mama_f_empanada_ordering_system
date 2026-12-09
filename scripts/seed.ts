/**
 * Seeds a database with the categories, products and time slots the app
 * needs to work at all.
 *
 *   npx tsx scripts/seed.ts                  # plan only, changes nothing
 *   npx tsx scripts/seed.ts --apply
 *   npx tsx scripts/seed.ts --apply --fixtures
 *
 * Why this exists: a fresh database has no products, so the menu renders
 * its empty state, and no future time slots, so no order can be placed
 * even with products. That makes a new Supabase project useless until it
 * is seeded, which is the thing standing between us and splitting dev from
 * production.
 *
 * It is **idempotent**. Everything is an upsert keyed on a unique column
 * (`slug` for categories and products, the `[startTime, endTime]` window
 * for slots), so running it twice changes nothing the second time. It
 * never touches Order, Payment, PaymentAttempt or OrderCounter — seeding
 * must not be able to damage order history.
 *
 * `--fixtures` adds an unavailable and an archived product, so the menu's
 * filters have something to filter. Dev only; do not pass it in production.
 */
import "dotenv/config";

import { prisma } from "../lib/prisma";

const apply = process.argv.includes("--apply");
const withFixtures = process.argv.includes("--fixtures");

/**
 * The shop's hours, in Manila time.
 *
 * This is the part that bites. Prisma stores DateTime as UTC, and the
 * machine running this script decides what a bare `new Date(y, m, d, 10)`
 * means — 10am on my laptop is +08:00, but on Vercel's runners it is UTC,
 * so the same code would seed slots eight hours apart depending on where
 * it ran. So the offset is written out explicitly and never inferred.
 *
 * The Philippines has no daylight saving, so a fixed +08:00 is correct
 * year-round. That would not be safe for a shop in a DST country.
 */
const MANILA_OFFSET = "+08:00";

/** Windows offered each day, as Manila wall-clock hours. */
const DAILY_WINDOWS = [
  { startHour: 10, endHour: 12, maxOrders: 5 },
  { startHour: 16, endHour: 18, maxOrders: 5 },
];

/** How many days ahead to open slots for. */
const DAYS_AHEAD = 7;

const CATEGORIES = [
  { slug: "empanadas", name: "Empanadas", displayOrder: 1 },
];

/**
 * Products, matching what is live today.
 *
 * Sold by the box only, one Product per box size, no variants — so "box of
 * 10" is part of the product, not an option on it. Prices are copied from
 * the live database rather than invented; confirm them before seeding a
 * database that will take real money.
 */
const PRODUCTS = [
  {
    slug: "chicken-empanada-box-10",
    name: "Chicken Empanada",
    description: "Box of 10",
    price: 450,
    categorySlug: "empanadas",
    displayOrder: 1,
  },
  {
    slug: "ham-cheese-box-10",
    name: "Ham & Cheese",
    description: "Box of 10",
    price: 450,
    categorySlug: "empanadas",
    displayOrder: 2,
  },
];

/** Dev-only rows that exist to be filtered out. Only with --fixtures. */
const FIXTURE_PRODUCTS = [
  {
    slug: "dev-sold-out-box-10",
    name: "Dev Sold Out",
    description: "Fixture: isAvailable false, must not appear on the menu",
    price: 400,
    categorySlug: "empanadas",
    displayOrder: 90,
    isAvailable: false,
    isArchived: false,
  },
  {
    slug: "dev-archived-box-10",
    name: "Dev Archived",
    description: "Fixture: isArchived true, must not appear on the menu",
    price: 400,
    categorySlug: "empanadas",
    displayOrder: 91,
    isAvailable: true,
    isArchived: true,
  },
];

/** A Manila wall-clock time on a given date, as a real instant. */
function manilaTime(date: Date, hour: number): Date {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  const h = String(hour).padStart(2, "0");
  return new Date(`${y}-${m}-${d}T${h}:00:00.000${MANILA_OFFSET}`);
}

function plannedSlots() {
  const slots: { startTime: Date; endTime: Date; maxOrders: number; displayOrder: number }[] = [];
  const today = new Date();

  for (let dayOffset = 1; dayOffset <= DAYS_AHEAD; dayOffset++) {
    const day = new Date(today);
    day.setUTCDate(day.getUTCDate() + dayOffset);

    DAILY_WINDOWS.forEach((window, index) => {
      slots.push({
        startTime: manilaTime(day, window.startHour),
        endTime: manilaTime(day, window.endHour),
        maxOrders: window.maxOrders,
        displayOrder: index,
      });
    });
  }

  // Slots starting from tomorrow only, so nothing seeded is already past.
  return slots.filter((slot) => slot.startTime.getTime() > Date.now());
}

async function main() {
  console.log(
    apply ? "\n=== APPLY: seeding ===" : "\n=== DRY RUN (pass --apply) ===",
  );
  if (withFixtures) console.log("    including dev fixtures");
  console.log();

  console.log("--- categories ---");
  for (const category of CATEGORIES) {
    const existing = await prisma.category.findUnique({
      where: { slug: category.slug },
      select: { id: true },
    });

    if (apply) {
      await prisma.category.upsert({
        where: { slug: category.slug },
        // An existing category keeps its name and order: someone may have
        // renamed it on purpose, and a seed should not argue.
        update: {},
        create: category,
      });
    }
    console.log(
      `  ${existing ? "exists" : apply ? "created" : "would create"}  ${category.slug}`,
    );
  }

  console.log("\n--- products ---");
  const products = withFixtures ? [...PRODUCTS, ...FIXTURE_PRODUCTS] : PRODUCTS;

  for (const { categorySlug, ...product } of products) {
    const category = await prisma.category.findUnique({
      where: { slug: categorySlug },
      select: { id: true },
    });

    if (!category) {
      // Only reachable on a dry run, where the category was not created.
      console.log(`  pending  ${product.slug} — needs category ${categorySlug}`);
      continue;
    }

    const existing = await prisma.product.findUnique({
      where: { slug: product.slug },
      select: { id: true },
    });

    if (apply) {
      await prisma.product.upsert({
        where: { slug: product.slug },
        // Price and availability are my mother's to change, and she
        // changes them through the admin routes. Re-running the seed must
        // not reset her edits, so an existing product is left alone.
        update: {},
        create: { ...product, categoryId: category.id },
      });
    }
    console.log(
      `  ${existing ? "exists" : apply ? "created" : "would create"}  ${product.slug}  P${product.price}`,
    );
  }

  console.log("\n--- time slots ---");
  const slots = plannedSlots();
  let created = 0;
  let existed = 0;

  for (const slot of slots) {
    const existing = await prisma.timeSlot.findUnique({
      where: { startTime_endTime: { startTime: slot.startTime, endTime: slot.endTime } },
      select: { id: true },
    });

    if (existing) {
      existed++;
    } else {
      created++;
      if (apply) await prisma.timeSlot.create({ data: slot });
    }
  }

  const fmt = new Intl.DateTimeFormat("en-PH", {
    timeZone: "Asia/Manila",
    dateStyle: "medium",
    timeStyle: "short",
  });
  for (const slot of slots.slice(0, 4)) {
    console.log(`  ${fmt.format(slot.startTime)} (Manila)  max ${slot.maxOrders}`);
  }
  if (slots.length > 4) console.log(`  ... ${slots.length - 4} more`);
  console.log(
    `  ${apply ? "created" : "would create"} ${created}, already present ${existed}`,
  );

  console.log("\n--- the menu as the app will now see it ---");
  const onMenu = await prisma.product.findMany({
    where: { isArchived: false, isAvailable: true, category: { isArchived: false } },
    select: { name: true, price: true },
    orderBy: { displayOrder: "asc" },
  });
  for (const product of onMenu) {
    console.log(`  ${product.name}  P${product.price.toString()}`);
  }
  if (onMenu.length === 0) console.log("  (empty — the menu would show nothing)");

  const futureSlots = await prisma.timeSlot.count({
    where: { isAvailable: true, startTime: { gt: new Date() } },
  });
  console.log(`\n  bookable slots in the future: ${futureSlots}`);
  if (futureSlots === 0) {
    console.log("  WARNING: no future slots, so no order can be placed.");
  }
  console.log();
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
