# Checkout — manual test

Scripts cover the schema, the payload and the formatters
(`scripts/verify-checkout.ts`, 21 assertions) and the error mapping
(`scripts/verify-api-client.ts`, 19). What they cannot reach is typing, the
slot radios, and the refetch when a slot fills up mid-form. That is this doc.

```
npm run dev
```

**Placing an order sends a real Telegram message to Mama F, and writes a real
row to the production database** — dev and production share one Supabase
project (see the README). Either warn her first, or use a second bot token
locally as `docs/deploy.md` suggests. Cancel the order afterwards and add its
number to `scripts/cleanup-test-data.ts`.

## 1. Getting there

| | Do | Expect |
| --- | --- | --- |
| 1.1 | Open `/checkout` with an empty cart | "Your cart is empty, so there is nothing to check out" and a link to the menu. No form |
| 1.2 | Add two products from `/menu`, open `/cart`, click **Checkout** | The checkout form, with both lines in the summary on the right |
| 1.3 | Check the summary totals | Line totals and estimated total match what `/cart` showed |

## 2. Validation — all of it client-side, none of it trusted

| | Do | Expect |
| --- | --- | --- |
| 2.1 | Press **Place order** with everything blank | "Please check the highlighted fields." Errors under Name, Phone, and the time slot |
| 2.2 | Type one character in Name, submit | Still an error — the minimum is 2 |
| 2.3 | Type `123` in Phone, submit | Error — the minimum is 7 |
| 2.4 | Fill name and phone, leave the time unchosen, submit | "Please choose a time." |
| 2.5 | Type `  Juan dela Cruz  ` with spaces, submit a valid form | Accepted; the order's name has no leading or trailing spaces |

## 3. Pickup vs delivery

| | Do | Expect |
| --- | --- | --- |
| 3.1 | With **Pickup** selected | No address field |
| 3.2 | Click **Delivery** | An address textarea appears |
| 3.3 | Submit with Delivery and a blank address | Error: "deliveryAddress is required when orderType is DELIVERY" |
| 3.4 | Type an address, switch back to **Pickup**, submit | Accepted. **Check the order in Prisma Studio: `deliveryAddress` must be null**, not the address you typed. The form drops it; the schema would allow it through |

## 4. Time slots

| | Do | Expect |
| --- | --- | --- |
| 4.1 | Read the slot list | 14 slots, two a day for a week, in Manila time |
| 4.2 | Compare with `curl http://localhost:3000/api/time-slots` | The same slots. `02:00:00.000Z` must display as 10:00 AM |
| 4.3 | Change your computer's timezone to something else and reload | **Still Manila times.** The pickup time is the shop's time, not the viewer's |
| 4.4 | Click a slot | It highlights; the radio is selected |

## 5. Placing one

| | Do | Expect |
| --- | --- | --- |
| 5.1 | Complete the form with **Cash on hand**, submit | Button reads "Placing your order…", then "Order placed" with an `MFE-` number and the total |
| 5.2 | Check the navbar | The cart badge is gone — the cart is cleared only after a successful response |
| 5.3 | Check Telegram | A message arrives with the order details |
| 5.4 | Press F5 on the confirmation | The cart is still empty. Going back does not resubmit |
| 5.5 | Place another with **GCash** | "Order placed" plus a note that the payment screen is not built yet. Status is PENDING, not AWAITING_PAYMENT_VERIFICATION — that comes in task 11 |

## 6. The failure that matters — a slot filling up mid-form

This is the one worth the effort. It is the normal case, not the edge case.

| | Do | Expect |
| --- | --- | --- |
| 6.1 | Pick a slot with `maxOrders: 5`. Place 5 orders into it (or set `maxOrders: 1` through the admin route and place one) | The slot is now full |
| 6.2 | In a second tab, open checkout with the form already filled and that same slot selected, then submit | "That time slot just filled up. Please pick another one — your cart is safe." |
| 6.3 | Check the cart | **Still full.** Nothing was lost |
| 6.4 | Check the slot list | Reloaded, and the full slot is gone from it — **without** needing a page refresh |
| 6.5 | Check the selection | Cleared, so pressing the button again cannot resubmit the dead slot |

On 6.4: the slot disappears because the form removes it, not because the API
stopped returning it. `GET /api/time-slots` serves future, available slots and
does **not** exclude ones at capacity — capacity is a count of live orders,
not a field on the slot. So the refetch brings the full slot straight back,
and only the form knows which slot just rejected it. This was wrong in the
first version: the slot came back, stayed selected, and the retry failed
identically.
| 6.6 | Pick another slot and submit | The order goes through |

## 7. Other failures

| | Do | Expect |
| --- | --- | --- |
| 7.1 | Submit with a slot selected, then delete that slot through the admin route before pressing the button | "That time slot is no longer offered." Slots reload |
| 7.2 | Archive or switch off a product that is in the cart, then submit | The API's own wording: "Product X is currently unavailable". The slots do *not* reload |
| 7.3 | Open devtools → Network → set Offline, submit | "Could not reach the server. Check your connection and try again." The form stays filled |
| 7.4 | Submit repeatedly to trip the rate limit (`lib/rate-limit.ts` has the numbers) | "Too many attempts. Please wait a minute and try again." **The Place order button goes disabled** — a retry cannot succeed yet |
| 7.5 | Double-click **Place order** quickly | One order, not two. The button disables while the request is in flight |

## 8. Afterwards

- Cancel every test order through the Telegram buttons or the admin route.
- Add the order numbers to `ORDER_NUMBERS` in `scripts/cleanup-test-data.ts`
  and run it with `--apply`.
- Re-run `npx tsx scripts/verify-menu.ts` to confirm nothing was disturbed.

## Known

- The confirmation is rendered in place, not at its own URL, so it cannot be
  bookmarked or shared. Task 12's tracking page is where an order gets a
  permanent address; the confirmation links to it.
- The GCash note is a placeholder. Task 11 replaces it with the QR and the
  reference number form.
- No quantity editing on this page — go back to the cart.
