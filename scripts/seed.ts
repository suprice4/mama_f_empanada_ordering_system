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
import { DEFAULT_DAYS_AHEAD, plannedSlots } from "../lib/shop-hours";

const apply = process.argv.includes("--apply");
const withFixtures = process.argv.includes("--fixtures");

/**
 * The shop's hours now live in lib/shop-hours.ts, because the rollover job
 * (POST /api/cron/time-slots) stamps out the same windows. Two copies of
 * "the shop opens at 10 and at 4" would drift the first time the hours
 * change, and the drift would show up as slots nobody expected.
 */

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
  const slots = plannedSlots(DEFAULT_DAYS_AHEAD);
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
