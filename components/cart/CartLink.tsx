"use client";

import Link from "next/link";

import { cartCount } from "@/lib/cart";
import { useCartStore } from "@/lib/cart.store";

/**
 * The navbar's cart link, with a count badge.
 *
 * The badge is rendered only once `hydrated` is true, and this is the one
 * piece of cart code that genuinely needs explaining.
 *
 * The server renders this link too, and the server has no localStorage, so
 * it always renders a count of 0. If the browser then drew "3" on its very
 * first pass, React would find markup that disagrees with the HTML it was
 * given and throw a hydration error. So the first client pass must match
 * the server's — empty — and the badge appears on the pass after the saved
 * cart has been read back.
 *
 * There is no Spring equivalent of this. A Thymeleaf template renders once,
 * on the server, and nothing re-checks it. React renders the same component
 * in two places and insists the two agree.
 */
export function CartLink() {
  const lines = useCartStore((state) => state.lines);
  const hydrated = useCartStore((state) => state.hydrated);
  const count = cartCount(lines);

  return (
    <Link
      href="/cart"
      className="relative font-medium text-[#3D2418] transition-colors hover:text-[#F47C20]"
    >
      Cart
      {hydrated && count > 0 && (
        <span
          className="absolute -right-4 -top-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#F47C20] px-1 text-xs font-bold text-white"
          aria-label={`${count} ${count === 1 ? "box" : "boxes"} in cart`}
        >
          {count}
        </span>
      )}
    </Link>
  );
}
