/**
 * Display formatting shared by the customer-facing pages.
 *
 * Both the menu and the cart had grown their own private `peso` formatter.
 * Two copies agree until one is changed, so they live here instead.
 *
 * Everything here is for the screen only. Money is computed server-side
 * and time slots are stored as instants; this file decides how they are
 * *shown*, never what they are.
 */

const peso = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  minimumFractionDigits: 0,
});

/** ₱450. No decimals, because every price in the shop is a whole peso. */
export function formatPeso(amount: number): string {
  return peso.format(amount);
}

/**
 * The shop's timezone, stated rather than inferred.
 *
 * Slots are stored as UTC instants. Formatting them with the *browser's*
 * zone would show a customer travelling abroad "6:00 PM" for a 10am
 * Manila pickup, which is a wrong answer delivered confidently. The shop
 * is in Manila, so the pickup time is a Manila time for everybody.
 */
const SHOP_TIME_ZONE = "Asia/Manila";

const slotDay = new Intl.DateTimeFormat("en-PH", {
  timeZone: SHOP_TIME_ZONE,
  weekday: "short",
  month: "short",
  day: "numeric",
});

const slotTime = new Intl.DateTimeFormat("en-PH", {
  timeZone: SHOP_TIME_ZONE,
  hour: "numeric",
  minute: "2-digit",
});

/** "Thu, Dec 10 · 10:00 AM – 12:00 PM" */
export function formatSlot(startTime: string | Date, endTime: string | Date): string {
  const start = new Date(startTime);
  const end = new Date(endTime);
  return `${slotDay.format(start)} · ${slotTime.format(start)} – ${slotTime.format(end)}`;
}

/** "Thu, Dec 10" — for grouping slots under a day heading. */
export function formatSlotDay(startTime: string | Date): string {
  return slotDay.format(new Date(startTime));
}
