/**
 * Un-archives a product by slug, putting it back on the public menu.
 *
 * Soft delete is one-way by design: no route handler, service or admin
 * screen can clear `isArchived`, because an accidental un-archive would
 * publish a product my mother meant to retire. That is the right default,
 * which is why this lives in `scripts/` and takes an explicit allowlist of
 * slugs rather than a `where` clause.
 *
 * Prints a plan and changes nothing unless you pass --apply:
 *
 *   npx tsx scripts/unarchive-product.ts
 *   npx tsx scripts/unarchive-product.ts --apply
 *
 * NOTE: one Supabase project still serves both dev and production, so
 * --apply publishes to the live menu immediately. Check the price and the
 * isAvailable flag in the printed plan before you run it.
 */
import "dotenv/config";

import { prisma } from "../lib/prisma";

/** Product slugs to restore. Deliberately a list, not a query. */
const SLUGS = ["beef-empanada"];

const apply = process.argv.includes("--apply");

async function main() {
  console.log(
    apply ? "=== APPLY: restoring products ===" : "=== DRY RUN (pass --apply) ===",
  );
  console.log();

  for (const slug of SLUGS) {
    const product = await prisma.product.findUnique({
      where: { slug },
      select: {
        id: true,
        name: true,
        price: true,
        isAvailable: true,
        isArchived: true,
        category: { select: { name: true, isArchived: true } },
      },
    });

    if (!product) {
      console.log(`  SKIP  ${slug} — no such product`);
      continue;
    }

    if (!product.isArchived) {
      console.log(`  SKIP  ${slug} — already on the menu`);
      continue;
    }

    console.log(`  ${product.name}  (${slug})`);
    console.log(`        price        P${product.price.toString()}`);
    console.log(`        isAvailable  ${product.isAvailable}`);
    console.log(`        category     ${product.category.name}`);

    // An un-archived product in an archived category still will not show:
    // findMenuProducts filters on both. Worth saying out loud rather than
    // letting the restore look like it failed.
    if (product.category.isArchived) {
      console.log(
        `        WARNING: category is archived, so this stays off the menu`,
      );
    }

    if (!product.isAvailable) {
      console.log(
        `        NOTE: isAvailable is false, so this stays off the menu`,
      );
    }

    if (apply) {
      await prisma.product.update({
        where: { id: product.id },
        data: { isArchived: false },
      });
      console.log(`        RESTORED`);
    } else {
      console.log(`        would set isArchived = false`);
    }
    console.log();
  }

  const onMenu = await prisma.product.count({
    where: { isArchived: false, isAvailable: true },
  });
  console.log(`=== products on the menu now: ${onMenu} ===`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
