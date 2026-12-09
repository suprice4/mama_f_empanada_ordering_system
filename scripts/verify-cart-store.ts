/**
 * Checks lib/cart.store.ts — the Zustand wiring, not the arithmetic.
 *
 *   npx tsx scripts/verify-cart-store.ts
 *
 * lib/cart.ts has its own script; this one covers what that cannot: that
 * the store's actions reach those functions, that only `lines` is written
 * to storage, and that a saved cart comes back on the next visit.
 *
 * It stubs `localStorage` on globalThis before importing the store, which
 * is why the import is dynamic — a static import would be hoisted above
 * the stub and the store would capture a missing localStorage.
 *
 * This is not a substitute for clicking the buttons. React's hydration
 * behaviour cannot be tested here; the point is that nothing below the
 * components is broken.
 */
import "dotenv/config";

const store = new Map<string, string>();

Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
    clear: () => store.clear(),
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
  },
});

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

const chicken = {
  productId: "258c1550-c193-4c62-8546-123f8a970401",
  slug: "chicken-empanada",
  name: "Chicken Empanada",
  price: 450,
};

async function main() {
  const { useCartStore } = await import("../lib/cart.store");

  console.log("\n=== actions reach the pure functions ===");
  useCartStore.getState().add(chicken, 2);

  check("add puts a line in", useCartStore.getState().lines.length === 1);
  useCartStore.getState().add(chicken);
  check(
    "add merges on a second call",
    useCartStore.getState().lines.length === 1 &&
      useCartStore.getState().lines[0].quantity === 3,
    `qty ${useCartStore.getState().lines[0].quantity}`,
  );

  useCartStore.getState().setQuantity(chicken.productId, 5);
  check(
    "setQuantity goes through",
    useCartStore.getState().lines[0].quantity === 5,
  );

  useCartStore.getState().setQuantity(chicken.productId, 0);
  check("quantity 0 drops the line", useCartStore.getState().lines.length === 0);

  useCartStore.getState().add(chicken, 2);
  useCartStore.getState().remove(chicken.productId);
  check("remove goes through", useCartStore.getState().lines.length === 0);

  useCartStore.getState().add(chicken, 4);
  useCartStore.getState().clear();
  check("clear empties the cart", useCartStore.getState().lines.length === 0);

  console.log("\n=== what lands in storage ===");
  useCartStore.getState().add(chicken, 2);

  const raw = store.get("mfe-cart");
  check("it saves under the key mfe-cart", raw !== undefined);

  const saved = JSON.parse(raw ?? "{}");
  check(
    "the saved line is there",
    saved.state?.lines?.length === 1 && saved.state.lines[0].quantity === 2,
    `qty ${saved.state?.lines?.[0]?.quantity}`,
  );
  check(
    "partialize keeps the hydrated flag out of storage",
    !("hydrated" in (saved.state ?? {})),
    Object.keys(saved.state ?? {}).join(","),
  );

  console.log("\n=== a saved cart comes back ===");
  // A fresh import would be cached, so rehydrate the same store instead:
  // this is exactly what persist does on a new page load.
  //
  // The saved value has to be put back by hand first. persist subscribes
  // to the store and writes on *every* state change, so emptying `lines`
  // to simulate a new page load also overwrites storage with the empty
  // cart - and then there is nothing left to rehydrate from. Snapshot,
  // reset, restore, rehydrate.
  const snapshot = store.get("mfe-cart")!;
  useCartStore.setState({ lines: [], hydrated: false });
  store.set("mfe-cart", snapshot);
  await useCartStore.persist.rehydrate();

  check(
    "the line is restored from storage",
    useCartStore.getState().lines.length === 1 &&
      useCartStore.getState().lines[0].quantity === 2,
    `${useCartStore.getState().lines.length} line(s)`,
  );
  check(
    "rehydrating sets hydrated, so the badge may render",
    useCartStore.getState().hydrated === true,
  );

  console.log(`\n=== ${passed} passed, ${failed} failed ===\n`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
