# Cart — manual test

The cart lives in the browser, so the two verification scripts cannot reach
the part that matters most: React hydration and the actual clicking. They
cover the arithmetic (`scripts/verify-cart.ts`, 27 assertions) and the
persistence wiring (`scripts/verify-cart-store.ts`, 11 assertions). This
doc covers the rest, and it has to be done by hand.

Start the dev server first:

```
npm run dev
```

Then open <http://localhost:3000/menu>.

## 1. Adding

| | Do | Expect |
| --- | --- | --- |
| 1.1 | Click **Add to cart** on Chicken Empanada | Label changes to "Added" for about a second, then back |
| 1.2 | Look at the navbar | A **1** badge appears on the Cart link |
| 1.3 | Click **Add to cart** on the same product again | Badge becomes **2**. Still one line in the cart, not two |
| 1.4 | Click **Add to cart** on Ham & Cheese | Badge becomes **3** |

## 2. The cart page

Open <http://localhost:3000/cart>.

| | Do | Expect |
| --- | --- | --- |
| 2.1 | Read the page | Two lines: Chicken Empanada ×2, Ham & Cheese ×1 |
| 2.2 | Check the line totals | ₱900 and ₱450 |
| 2.3 | Check the estimated total | ₱1,350 |
| 2.4 | Press **+** on Ham & Cheese | Quantity 2, line total ₱900, estimated total ₱1,800, navbar badge 4 |
| 2.5 | Press **−** twice on Ham & Cheese | The line disappears entirely — it is never shown at quantity 0 |
| 2.6 | Press **Remove** on Chicken Empanada | Cart is empty, "Your cart is empty" with a link to the menu, badge gone |

## 3. Persistence

| | Do | Expect |
| --- | --- | --- |
| 3.1 | Add two products, then press F5 | Both lines are still there with the same quantities |
| 3.2 | Open devtools → Application → Local Storage | A key `mfe-cart` holding `{"state":{"lines":[...]},"version":0}` |
| 3.3 | Confirm what is in it | `productId`, `slug`, `name`, `price`, `quantity` — and **no** `hydrated` flag |
| 3.4 | Close the tab, reopen <http://localhost:3000/cart> | Cart still has the items |
| 3.5 | Press **Clear cart**, then F5 | Still empty |

## 4. Hydration — the one that breaks silently

This is the check worth doing carefully, because the failure mode is a
console error on a page that otherwise looks fine.

| | Do | Expect |
| --- | --- | --- |
| 4.1 | With items in the cart, open devtools → Console and hard-reload `/cart` | **No hydration error.** Nothing about "server rendered HTML didn't match" |
| 4.2 | Watch the page as it loads | "Loading your cart…" for an instant, then the lines. It must never flash "Your cart is empty" |
| 4.3 | Hard-reload `/menu` with items in the cart | The badge appears a moment after the page, not during. No hydration error |
| 4.4 | View source on `/cart` (Ctrl+U — the real HTML, not the inspector) | Contains "Loading your cart…" and no product names. The server has no localStorage, so it must render the empty state |

## 5. Not wired up yet

| | Do | Expect |
| --- | --- | --- |
| 5.1 | Look at the **Checkout** button | Greyed out and does nothing. Task 9 |
| 5.2 | Edit `price` in localStorage to `1`, reload | The cart shows ₱1 — expected, it is display data. The server recomputes the real total at checkout, which is why `toOrderItems` sends no price. Re-check this once task 9 exists: the confirmed order must come back at ₱450 |

## Known

- Quantity has no upper bound. The order API only requires a positive
  integer, so a cart cap would reject orders the server would accept. If a
  cap is wanted it belongs in `validations/order.validation.ts` first.
- Adding from the menu always adds one box. A quantity picker on the menu
  card was not built; quantities are changed on the cart page.
