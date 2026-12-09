"use client";

import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { useCartStore } from "@/lib/cart.store";
import type { CartAddition } from "@/lib/cart";

/**
 * The only interactive part of a menu card.
 *
 * This file carries "use client", not the menu page. That is the point of
 * the split: `app/menu/page.tsx` stays a Server Component that queries the
 * database directly, and only this button — a few lines of JavaScript —
 * is shipped to the browser. Marking the page itself would turn the whole
 * menu into a client component, and a client component cannot import
 * productService, so the data would have to come back over HTTP after all.
 */
export function AddToCartButton({ product }: { product: CartAddition }) {
  const add = useCartStore((state) => state.add);
  const [justAdded, setJustAdded] = useState(false);

  function handleClick() {
    add(product);

    // Feedback without a toast library: the label changes for a moment.
    // Without it, adding a second box of something already in the cart
    // looks like nothing happened, because the card itself never changes.
    setJustAdded(true);
    setTimeout(() => setJustAdded(false), 1200);
  }

  return (
    <Button onClick={handleClick} aria-label={`Add ${product.name} to cart`}>
      {justAdded ? "Added" : "Add to cart"}
    </Button>
  );
}
