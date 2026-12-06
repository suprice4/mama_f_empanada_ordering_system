import { z } from "zod";
import { paginationQuerySchema } from "@/lib/pagination";

// --- Shared field-level schemas ---------------------------------------

/**
 * Slots are one-off dated windows, so both ends are absolute instants,
 * not times of day. We require an explicit UTC `Z` or numeric offset
 * (e.g. "2026-12-07T14:00:00+08:00") rather than accepting a bare
 * "2026-12-07T14:00:00": without an offset the value's meaning depends
 * on whichever machine parses it, and a shop that books by the hour
 * cannot afford that ambiguity.
 */
export const dateTimeSchema = z
  .iso
  .datetime({ offset: true, error: "Must be an ISO-8601 datetime with a UTC Z or offset, e.g. 2026-12-07T14:00:00+08:00" })
  .transform((value) => new Date(value));

export const maxOrdersSchema = z
  .number({ error: "maxOrders must be a number" })
  .int("maxOrders must be an integer")
  .min(1, "maxOrders must be at least 1");

export const displayOrderSchema = z
  .number({ error: "displayOrder must be a number" })
  .int("displayOrder must be an integer")
  .nonnegative("displayOrder cannot be negative");

/**
 * Guards the endTime-after-startTime comparison.
 *
 * Zod 4 still runs object-level `.refine` checks even when a field-level
 * check already failed, and a field whose check failed has NOT been
 * through its `.transform` — so these values can still be the raw
 * strings. Returning `true` for a non-Date lets the field's own error be
 * the one reported, instead of crashing on `.getTime()`.
 */
function endsAfterStart(data: { startTime?: unknown; endTime?: unknown }): boolean {
  const { startTime, endTime } = data;
  if (!(startTime instanceof Date) || !(endTime instanceof Date)) return true;
  return endTime.getTime() > startTime.getTime();
}

// --- Request body schemas -----------------------------------------------

/**
 * POST /api/time-slots
 */
export const createTimeSlotSchema = z
  .object({
    startTime: dateTimeSchema,
    endTime: dateTimeSchema,
    maxOrders: maxOrdersSchema,
    isAvailable: z.boolean().optional(),
    displayOrder: displayOrderSchema.optional(),
  })
  .refine(endsAfterStart, {
    error: "endTime must be after startTime",
    path: ["endTime"],
  });

/**
 * PATCH /api/time-slots/[id]
 *
 * Partial, so endTime-after-startTime can only be checked here when BOTH
 * are supplied. When only one side is sent, the other comes from the
 * stored row, so that comparison belongs in the service — see
 * timeSlotService.updateTimeSlot.
 */
export const updateTimeSlotSchema = z
  .object({
    startTime: dateTimeSchema,
    endTime: dateTimeSchema,
    maxOrders: maxOrdersSchema,
    isAvailable: z.boolean(),
    displayOrder: displayOrderSchema,
  })
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    error: "At least one field must be provided",
  })
  .refine(endsAfterStart, {
    error: "endTime must be after startTime",
    path: ["endTime"],
  });

/**
 * PATCH /api/time-slots/[id]/availability
 * The "turn off" switch. TimeSlot has no isArchived and is never hard
 * deleted once it has orders, so this is the primary way to retire a slot.
 */
export const setTimeSlotAvailabilitySchema = z.object({
  isAvailable: z.boolean({ error: "isAvailable must be a boolean" }),
});

// --- Query / param schemas -----------------------------------------------

const booleanQueryTransform = z
  .enum(["true", "false"])
  .optional()
  .transform((value) => value === "true");

/**
 * GET /api/time-slots?includePast=true&includeUnavailable=true&page=1&limit=20
 *
 * Both flags default to false, which is the public/customer view: only
 * slots that are still bookable. Passing either flag is the admin view.
 * TODO(task 5): both flags must be admin-only once auth exists.
 */
export const timeSlotQuerySchema = paginationQuerySchema.extend({
  includePast: booleanQueryTransform,
  includeUnavailable: booleanQueryTransform,
});

export const timeSlotIdParamSchema = z.object({
  id: z.string().uuid("id must be a valid UUID"),
});

// --- Inferred types --------------------------------------------------------
// These schemas transform (ISO string -> Date), so inputs use z.input.

export type CreateTimeSlotInput = z.input<typeof createTimeSlotSchema>;
export type UpdateTimeSlotInput = z.input<typeof updateTimeSlotSchema>;
export type TimeSlotQueryInput = z.input<typeof timeSlotQuerySchema>;
export type SetTimeSlotAvailabilityInput = z.input<
  typeof setTimeSlotAvailabilitySchema
>;
