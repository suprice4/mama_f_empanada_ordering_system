/**
 * Checks the product availability toggle — the one my mother drives from
 * Telegram with /menu.
 *
 *   npx tsx scripts/verify-product-toggle.ts
 *
 * The gap this closes: isAvailable existed from day one, but the only way
 * to change it was PATCH /api/products/:id/availability with an admin
 * bearer token. So when she ran out of ham and cheese on a Saturday, the
 * website kept selling it until I was at my laptop.
 *
 * Nothing here talks to Telegram — it exercises the service and the
 * callback encoding, which is where the logic is. The Telegram wiring is
 * in manual-tests/product-availability.md, because the only honest test of
 * a button is pressing it.
 *
 * It leaves every product exactly as it found it.
 */
import "dotenv/config";

import { prisma } from "../lib/prisma";
import { productService } from "../services/product.service";
import {
  decodeCallbackData,
  encodeToggleProductCallback,
  isWithinCallbackLimit,
} from "../lib/telegram-callback";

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
  console.log("\n=== product availability toggle ===\n");

  // --- the callback wire format ----------------------------------------
  // Checked first and without the database: if 64 bytes is exceeded,
  // Telegram rejects the whole message and the menu never appears at all.
  const fakeId = "11111111-2222-3333-4444-555555555555";
  const encoded = encodeToggleProductCallback(fakeId);

  check("callback fits Telegram's 64 bytes", isWithinCallbackLimit(encoded), `${encoded.length} bytes`);

  const decoded = decodeCallbackData(encoded);
  check(
    "callback round-trips",
    decoded?.kind === "toggleProduct" && decoded.productId === fakeId,
    JSON.stringify(decoded),
  );

  // The prefixes share a namespace with the payment ones, so a typo could
  // make a "mark sold out" button verify a payment.
  check(
    "pa: is not confused with pv: or pr:",
    decodeCallbackData(`pv:${fakeId}`)?.kind === "verifyPayment" &&
      decodeCallbackData(`pr:n:${fakeId}`)?.kind === "rejectPayment",
  );

  check("junk decodes to null, never throws", decodeCallbackData("pa:") === null);

  // --- the owner's menu -------------------------------------------------
  const ownerMenu = await productService.getOwnerMenu();
  check("the owner menu is not empty", ownerMenu.length > 0, `${ownerMenu.length} products`);

  const archivedCount = await prisma.product.count({ where: { isArchived: true } });
  const ownerIds = new Set(ownerMenu.map((product) => product.id));
  const archived = await prisma.product.findMany({
    where: { isArchived: true },
    select: { id: true, name: true },
  });

  check(
    "archived products are not on the owner menu",
    archived.every((product) => !ownerIds.has(product.id)),
    `${archivedCount} archived in the database`,
  );

  // --- the toggle -------------------------------------------------------
  const subject = ownerMenu[0];
  const before = subject.isAvailable;

  const off = await productService.toggleAvailability(subject.id);
  check(
    "toggling flips the value",
    off.isAvailable === !before,
    `${before} -> ${off.isAvailable}`,
  );

  // The owner menu must show the switched-off product — it is exactly the
  // one she wants to switch back on. The customer menu must not.
  const ownerAfter = await productService.getOwnerMenu();
  check(
    "the owner still sees it after switching it off",
    ownerAfter.some((product) => product.id === subject.id),
    subject.name,
  );

  const customerMenu = await productService.getMenu();
  const customerIds = new Set(
    customerMenu.flatMap((section) => section.products.map((product) => product.id)),
  );

  check(
    "the customer menu follows the toggle",
    off.isAvailable ? customerIds.has(subject.id) : !customerIds.has(subject.id),
    `isAvailable ${off.isAvailable}, on customer menu ${customerIds.has(subject.id)}`,
  );

  const back = await productService.toggleAvailability(subject.id);
  check(
    "toggling again flips it back",
    back.isAvailable === before,
    `${off.isAvailable} -> ${back.isAvailable}`,
  );

  // --- refusals ---------------------------------------------------------
  let missingRefused = false;
  try {
    await productService.toggleAvailability("11111111-1111-1111-1111-111111111111");
  } catch (error) {
    missingRefused = (error as Error).constructor.name === "NotFoundError";
  }
  check("a missing product is a NotFoundError", missingRefused);

  if (archived.length === 0) {
    console.log("  SKIP  archived product refusal (no archived product to try)");
  } else {
    let archivedRefused = false;
    try {
      await productService.toggleAvailability(archived[0].id);
    } catch (error) {
      archivedRefused = (error as Error).constructor.name === "ValidationError";
    }
    check(
      "an archived product is refused",
      archivedRefused,
      archived[0].name,
    );
  }

  // --- nothing left behind ---------------------------------------------
  const finalMenu = await productService.getOwnerMenu();
  const unchanged = finalMenu.every((product) => {
    const original = ownerMenu.find((item) => item.id === product.id);
    return original && original.isAvailable === product.isAvailable;
  });

  check("every product is as it was found", unchanged);

  console.log(`\n  ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
