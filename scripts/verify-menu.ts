/**
 * Checks productService.getMenu(), the data behind the menu page.
 *
 *   npx tsx scripts/verify-menu.ts
 *
 * Read-only: it asserts against whatever is in the database and writes
 * nothing, so it is safe to run against production.
 */
import "dotenv/config";

import { prisma } from "../lib/prisma";
import { productService } from "../services/product.service";

let passed = 0;
let failed = 0;
function check(label: string, ok: boolean, detail = "") {
  if (ok) {
    passed++;
    console.log(`  PASS  ${label}${detail ? ` -> ${detail}` : ""}`);
  } else {
    failed++;
    console.log(`  FAIL  ${label}${detail ? ` -> ${detail}` : ""}`);
  }
}

async function main() {
  const menu = await productService.getMenu();

  console.log("\n=== the menu as the page will see it ===");
  for (const section of menu) {
    console.log(`  ${section.category.name} (${section.category.slug})`);
    for (const p of section.products) {
      console.log(`      ${p.name}  P${p.price}  id=${p.id.slice(0, 8)}...`);
    }
  }

  console.log("\n=== shape ===");
  const all = menu.flatMap((s) => s.products);
  check("the menu is not empty", all.length > 0, `${all.length} product(s)`);
  check(
    "every product carries an id, so it can be ordered",
    all.every((p) => typeof p.id === "string" && p.id.length > 0),
  );
  check(
    "every price is a plain number, not a Decimal",
    all.every((p) => typeof p.price === "number" && Number.isFinite(p.price)),
    all.map((p) => typeof p.price).join(","),
  );
  check(
    "no category appears twice",
    new Set(menu.map((s) => s.category.slug)).size === menu.length,
  );
  check("no section is empty", menu.every((s) => s.products.length > 0));

  console.log("\n=== it hides what the public must not see ===");
  const hidden = await prisma.product.findMany({
    where: { OR: [{ isAvailable: false }, { isArchived: true }] },
    select: { name: true, isAvailable: true, isArchived: true },
  });
  for (const h of hidden) {
    const shown = all.some((p) => p.name === h.name);
    check(
      `"${h.name}" stays off the menu`,
      !shown,
      h.isArchived ? "archived" : "unavailable",
    );
  }
  if (hidden.length === 0) {
    console.log("  (nothing unavailable or archived in the database to check)");
  }

  const archivedCats = await prisma.category.count({ where: { isArchived: true } });
  console.log(`\n  archived categories in the database: ${archivedCats}`);

  console.log("\n=== ordering ===");
  // The page relies on the repository's ORDER BY rather than sorting again,
  // so if that ordering ever changes this is what catches it.
  const cats = await prisma.category.findMany({
    where: { isArchived: false },
    orderBy: { displayOrder: "asc" },
    select: { slug: true, displayOrder: true },
  });
  const expected = cats.map((c) => c.slug).filter((slug) =>
    menu.some((s) => s.category.slug === slug),
  );
  check(
    "categories come back in displayOrder",
    JSON.stringify(expected) === JSON.stringify(menu.map((s) => s.category.slug)),
    menu.map((s) => s.category.slug).join(" -> "),
  );

  console.log(`\n=== ${passed} passed, ${failed} failed ===\n`);
  await prisma.$disconnect();
  process.exit(failed === 0 ? 0 : 1);
}

main().catch(async (error) => {
  console.error(error);
  await prisma.$disconnect();
  process.exit(1);
});
