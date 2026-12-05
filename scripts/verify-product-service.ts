import { productService } from "@/services/product.service";

async function main() {
  console.log("=== verify-product-service: pagination + filters ===\n");

  console.log("--- Default (page 1, limit 20, no filters) ---");
  const defaultResult = await productService.getAllProducts({});
  console.log(
    `total=${defaultResult.pagination.total} returned=${defaultResult.data.length} totalPages=${defaultResult.pagination.totalPages}`
  );
  console.log(
    defaultResult.data.map((p) => ({ name: p.name, isArchived: p.isArchived, isAvailable: p.isAvailable }))
  );

  console.log("\n--- Page 1, limit 2 ---");
  const smallPage = await productService.getAllProducts({ page: 1, limit: 2 });
  console.log(
    `total=${smallPage.pagination.total} returned=${smallPage.data.length} page=${smallPage.pagination.page} totalPages=${smallPage.pagination.totalPages}`
  );

  console.log("\n--- Page 2, limit 2 (should differ from page 1) ---");
  const page2 = await productService.getAllProducts({ page: 2, limit: 2 });
  console.log(
    `total=${page2.pagination.total} returned=${page2.data.length} page=${page2.pagination.page}`
  );
  console.log(page2.data.map((p) => p.name));

  console.log("\n--- includeArchived=true (should include the leftover archived test product) ---");
  const withArchived = await productService.getAllProducts({ includeArchived: true, limit: 100 });
  console.log(`total=${withArchived.pagination.total}`);
  console.log(
    withArchived.data.some((p) => p.id === "1143d335-10e1-4558-8c01-72b72ec9c16d")
      ? "FOUND known archived test product in results (expected with includeArchived=true)"
      : "Known archived test product NOT found — check if it still exists in the DB"
  );

  console.log("\n--- includeArchived=false (default) — archived test product must be excluded ---");
  const withoutArchived = await productService.getAllProducts({ limit: 100 });
  console.log(
    withoutArchived.data.some((p) => p.id === "1143d335-10e1-4558-8c01-72b72ec9c16d")
      ? "BUG: archived product leaked into default (non-archived) results"
      : "OK: archived product correctly excluded from default results"
  );

  console.log("\n--- includeUnavailable=true vs false ---");
  const withUnavailable = await productService.getAllProducts({ includeUnavailable: true, limit: 100 });
  const withoutUnavailable = await productService.getAllProducts({ limit: 100 });
  console.log(
    `with includeUnavailable=true: total=${withUnavailable.pagination.total}; default: total=${withoutUnavailable.pagination.total}`
  );
  console.log(
    withUnavailable.pagination.total >= withoutUnavailable.pagination.total
      ? "OK: includeUnavailable=true returns >= default total"
      : "BUG: includeUnavailable=true returned fewer than default"
  );

  console.log("\n--- categoryId filter (replace with a real category id from your DB) ---");
  console.log("Skipped — no hardcoded categoryId available. Run manually with a real id, e.g.:");
  console.log(
    `  await productService.getAllProducts({ categoryId: "PASTE-REAL-CATEGORY-UUID-HERE" })`
  );

  console.log("\n--- categoryId filter (manual check) ---");

const byCategory = await productService.getAllProducts({

  categoryId: "96ad6439-883c-44fd-9d81-255fb71f389f",

});

console.log(`total=${byCategory.pagination.total}`);

console.log(byCategory.data.map((p) => ({ name: p.name, categoryId: p.categoryId })));

  console.log("\n=== done ===");
  process.exit(0);
}

main().catch((err) => {
  console.error("verify-product-service failed:", err);
  process.exit(1);
});