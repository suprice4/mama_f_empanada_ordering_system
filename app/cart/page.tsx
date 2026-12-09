"use client";

import Link from "next/link";

import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Container } from "@/components/ui/Container";
import { Section } from "@/components/ui/Section";
import { cartTotal } from "@/lib/cart";
import { useCartStore } from "@/lib/cart.store";

/**
 * The cart page, and the one page in the app that is a client component
 * from the top down. It has no server data at all: everything it shows
 * came out of localStorage, so there is nothing for a Server Component to
 * fetch and no reason to make it one.
 *
 * Contrast app/menu/page.tsx, which is a Server Component with a single
 * client button inside it. Which one a page should be is decided by where
 * its data lives, not by whether it has buttons.
 */

const peso = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  minimumFractionDigits: 0,
});

export default function CartPage() {
  const lines = useCartStore((state) => state.lines);
  const hydrated = useCartStore((state) => state.hydrated);
  const setQuantity = useCartStore((state) => state.setQuantity);
  const remove = useCartStore((state) => state.remove);
  const clear = useCartStore((state) => state.clear);

  return (
    <div className="bg-[#FFF8F1]">
      <Section>
        <Container>
          <h1 className="text-4xl font-extrabold leading-tight text-[#3D2418] md:text-5xl">
            Your Cart
          </h1>

          {/* Until the saved cart is read back, the server's render and the
              browser's first render must agree, and the server always sees
              an empty cart. Showing "empty" here would flash the wrong
              message at someone who has items, so it says nothing yet. */}
          {!hydrated ? (
            <p className="mt-10 text-gray-600">Loading your cart…</p>
          ) : lines.length === 0 ? (
            <div className="mt-10">
              <p className="text-lg text-gray-700">Your cart is empty.</p>
              <Link href="/menu" className="mt-6 inline-block">
                <Button>Browse the menu</Button>
              </Link>
            </div>
          ) : (
            <>
              <ul className="mt-10 space-y-4">
                {lines.map((line) => (
                  <li key={line.productId}>
                    <Card className="flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <h2 className="text-lg font-bold text-[#3D2418]">
                          {line.name}
                        </h2>
                        <p className="mt-1 text-sm text-gray-600">
                          {peso.format(line.price)} each
                        </p>
                      </div>

                      <div className="flex items-center gap-4">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setQuantity(line.productId, line.quantity - 1)
                            }
                            aria-label={`One fewer box of ${line.name}`}
                            className="h-9 w-9 rounded-lg border border-[#F47C20] text-lg font-bold text-[#F47C20] transition-colors hover:bg-orange-50"
                          >
                            −
                          </button>

                          <span
                            aria-live="polite"
                            className="w-10 text-center font-semibold text-[#3D2418]"
                          >
                            {line.quantity}
                          </span>

                          <button
                            type="button"
                            onClick={() =>
                              setQuantity(line.productId, line.quantity + 1)
                            }
                            aria-label={`One more box of ${line.name}`}
                            className="h-9 w-9 rounded-lg border border-[#F47C20] text-lg font-bold text-[#F47C20] transition-colors hover:bg-orange-50"
                          >
                            +
                          </button>
                        </div>

                        <span className="w-24 text-right text-lg font-extrabold text-[#F47C20]">
                          {peso.format(line.price * line.quantity)}
                        </span>

                        <button
                          type="button"
                          onClick={() => remove(line.productId)}
                          className="text-sm font-medium text-gray-500 underline transition-colors hover:text-[#3D2418]"
                        >
                          Remove
                        </button>
                      </div>
                    </Card>
                  </li>
                ))}
              </ul>

              <div className="mt-10 flex flex-wrap items-center justify-between gap-6 border-t border-orange-100 pt-6">
                <button
                  type="button"
                  onClick={clear}
                  className="text-sm font-medium text-gray-500 underline transition-colors hover:text-[#3D2418]"
                >
                  Clear cart
                </button>

                <div className="flex items-center gap-6">
                  <div className="text-right">
                    <p className="text-sm text-gray-600">
                      {/* Named "estimated" on purpose. The server recomputes
                          every total from its own prices at checkout, and
                          this number must never be mistaken for the one
                          that will be charged. */}
                      Estimated total
                    </p>
                    <p className="text-2xl font-extrabold text-[#3D2418]">
                      {peso.format(cartTotal(lines))}
                    </p>
                  </div>

                  {/* Inert until task 9 builds checkout. */}
                  <Button disabled className="disabled:opacity-50">
                    Checkout
                  </Button>
                </div>
              </div>
            </>
          )}
        </Container>
      </Section>
    </div>
  );
}
