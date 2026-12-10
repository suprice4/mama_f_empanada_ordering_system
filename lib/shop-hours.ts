/**
 * When the shop offers slots, in one place.
 *
 * This lived in scripts/seed.ts, which was fine while seeding was the only
 * thing that created slots. Now the rollover job creates them too, and two
 * copies of "the shop opens at 10 and at 4" would drift the first time the
 * hours change.
 *
 * Time slots are one-off dated rows, not a recurring rule — that is
 * settled architecture, because capacity is counted per row and a
 * recurring rule has nothing to count against. So the hours live here and
 * get stamped out into rows by whoever needs them.
 */

/**
 * The shop's UTC offset, written out rather than inferred.
 *
 * `new Date(y, m, d, 10)` means 10am *in whatever zone the machine is in*
 * — +08:00 on my laptop, UTC on Vercel's runners. The same code would
 * create slots eight hours apart depending on where it ran, and both
 * would look plausible.
 *
 * The Philippines has no daylight saving, which is the only reason a
 * fixed offset is safe. For a shop in a DST country this would need a real
 * timezone library.
 */
export const MANILA_OFFSET = "+08:00";

/** The windows offered each day, as Manila wall-clock hours. */
export const DAILY_WINDOWS = [
  { startHour: 10, endHour: 12, maxOrders: 5 },
  { startHour: 16, endHour: 18, maxOrders: 5 },
];

/** How many days ahead to keep slots open. */
export const DEFAULT_DAYS_AHEAD = 14;

/**
 * Below this many days of runway, something is wrong and I want to be told.
 *
 * Half the window: a healthy rollover keeps 14 days open, so dropping to 7
 * means the job has not done its work for a week. It is a wide margin on
 * purpose — the alarm should fire with a week left to fix it, not on the
 * morning the shop goes dead.
 */
export const LOW_RUNWAY_DAYS = 7;

export type PlannedSlot = {
  startTime: Date;
  endTime: Date;
  maxOrders: number;
  displayOrder: number;
};

/** A Manila wall-clock time on a given date, as a real instant. */
export function manilaTime(date: Date, hour: number): Date {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  const h = String(hour).padStart(2, "0");
  return new Date(`${y}-${m}-${d}T${h}:00:00.000${MANILA_OFFSET}`);
}

/**
 * Every slot that should exist between tomorrow and `daysAhead` days out.
 *
 * Starts at tomorrow, not today: a slot that has already started is no use
 * to anyone, and a slot a few hours away is not much better for a shop
 * that bakes to order.
 *
 * `now` is a parameter so a caller owns the clock — one timestamp per run,
 * and a test can pick its own.
 */
export function plannedSlots(
  daysAhead = DEFAULT_DAYS_AHEAD,
  now = new Date(),
): PlannedSlot[] {
  const slots: PlannedSlot[] = [];

  for (let dayOffset = 1; dayOffset <= daysAhead; dayOffset++) {
    const day = new Date(now);
    day.setUTCDate(day.getUTCDate() + dayOffset);

    DAILY_WINDOWS.forEach((window, index) => {
      slots.push({
        startTime: manilaTime(day, window.startHour),
        endTime: manilaTime(day, window.endHour),
        maxOrders: window.maxOrders,
        displayOrder: index,
      });
    });
  }

  // Guards the boundary: depending on the hour this runs, the first day's
  // early window can already be in the past.
  return slots.filter((slot) => slot.startTime.getTime() > now.getTime());
}
