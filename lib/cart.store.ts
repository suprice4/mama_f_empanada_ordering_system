/**
 * The cart as a Zustand store: the browser's copy of an order in progress.
 *
 * There is no cart table. A cart is worth nothing until it becomes an
 * order, and a logged-out customer has nowhere to hang one anyway, so it
 * lives in the browser and nowhere else.
 *
 * Coming from Spring, the instinct is a session-scoped bean on the server.
 * That instinct is what forces session affinity and a session store on you
 * later; here the cart never reaches the server until checkout POSTs it.
 *
 * All the logic is in `cart.ts`. This file is wiring: it holds the array,
 * hands each action to a pure function, and persists the result.
 */
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

import {
  addLine,
  removeLine,
  setQuantity,
  type CartAddition,
  type CartLine,
} from "./cart";

type CartState = {
  lines: CartLine[];
  /** False until the saved cart has been read back, to avoid a hydration mismatch. */
  hydrated: boolean;
  add: (product: CartAddition, quantity?: number) => void;
  remove: (productId: string) => void;
  setQuantity: (productId: string, quantity: number) => void;
  clear: () => void;
  /** Called by the persist middleware once the saved cart is read back. */
  setHydrated: () => void;
};

export const useCartStore = create<CartState>()(
  persist(
    (set) => ({
      lines: [],
      hydrated: false,
      add: (product, quantity = 1) =>
        set((state) => ({ lines: addLine(state.lines, product, quantity) })),
      remove: (productId) =>
        set((state) => ({ lines: removeLine(state.lines, productId) })),
      setQuantity: (productId, quantity) =>
        set((state) => ({
          lines: setQuantity(state.lines, productId, quantity),
        })),
      clear: () => set({ lines: [] }),
      setHydrated: () => set({ hydrated: true }),
    }),
    {
      name: "mfe-cart",

      // The server renders this page too, and there is no localStorage
      // there. createJSONStorage returns undefined when the getter throws,
      // which makes persist skip storage on the server instead of crashing.
      storage: createJSONStorage(() => localStorage),

      // Only the data is saved. Persisting `hydrated` would write `true`
      // into storage and defeat the flag on the next visit.
      partialize: (state) => ({ lines: state.lines }),

      onRehydrateStorage: () => (state) => {
        state?.setHydrated();
      },
    },
  ),
);

export function useCartHydrated(): boolean {
  return useCartStore((state) => state.hydrated);
}
