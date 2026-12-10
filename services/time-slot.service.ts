import { timeSlotRepository } from "@/repositories/time-slot.repository";
import { NotFoundError, ConflictError, ValidationError } from "@/lib/errors";
import { getPaginationParams, buildPaginatedResponse } from "@/lib/pagination";
import { DEFAULT_DAYS_AHEAD, LOW_RUNWAY_DAYS, plannedSlots } from "@/lib/shop-hours";
import {
  createTimeSlotSchema,
  updateTimeSlotSchema,
  setTimeSlotAvailabilitySchema,
  type CreateTimeSlotInput,
  type UpdateTimeSlotInput,
} from "@/validations/time-slot.validation";

/**
 * TimeSlot has no isArchived — unlike Category and Product it is not soft
 * deleted. `isAvailable: false` is the "turn off" switch, and a slot that
 * already has orders can never be hard deleted at all (see deleteTimeSlot).
 */
export const timeSlotService = {
  /**
   * Keeps a rolling window of bookable slots open.
   *
   * Why this exists: the seed script created seven days of slots once, and
   * nothing created any after that. On the seventh day the shop would have
   * silently stopped taking orders — the menu still loads, the cart still
   * works, and checkout just says there are no available times. No error,
   * no alert, orders simply stop. My mother has no way to create a slot
   * herself, so it would have stayed broken until I noticed.
   *
   * Idempotent, and that is the whole design. It asks for every window
   * that should exist in the next `daysAhead` days and creates only the
   * ones missing, so running it twice an hour or once a week both end in
   * the same state. There is no bookkeeping of "when did I last run",
   * which is the part that usually rots.
   *
   * It never touches an existing slot. If my mother switched one off, or
   * changed its capacity, re-running must not undo that — the same reason
   * seed.ts upserts with `update: {}`.
   */
  async ensureRollingWindow(options: { daysAhead?: number; now?: Date } = {}) {
    const now = options.now ?? new Date();
    const planned = plannedSlots(options.daysAhead ?? DEFAULT_DAYS_AHEAD, now);

    const created: Date[] = [];
    let existing = 0;

    for (const slot of planned) {
      // One lookup per window rather than a bulk insert with skipDuplicates:
      // the number of windows is small (two a day), and this reports which
      // slots were actually new, which is what makes the job's log useful.
      const found = await timeSlotRepository.findByWindow(
        slot.startTime,
        slot.endTime,
      );

      if (found) {
        existing++;
        continue;
      }

      await timeSlotRepository.create(slot);
      created.push(slot.startTime);
    }

    const bookable = await timeSlotRepository.countBookable(now);
    const last = await timeSlotRepository.findLastBookable(now);

    // The runway is the number that actually matters: how many days before
    // checkout has nothing to offer. `created` and `bookable` are inputs to
    // it, not the answer.
    const runwayDays = last
      ? (last.startTime.getTime() - now.getTime()) / 86_400_000
      : 0;

    return {
      created: created.length,
      existing,
      bookable,
      runwayDays: Math.round(runwayDays * 10) / 10,
      lastSlotAt: last?.startTime.toISOString() ?? null,
      // Healthy means the window reaches at least as far as the alarm
      // threshold. Computed here rather than by each caller, so the route,
      // the notification and the test cannot disagree about what "fine"
      // means.
      healthy: runwayDays >= LOW_RUNWAY_DAYS,
      // ISO strings rather than Dates: this is a response shape, and the
      // route serializes it.
      createdWindows: created.map((startTime) => startTime.toISOString()),
    };
  },

  /**
   * Default view is the public/customer one: only slots that are still
   * bookable (future AND available). Either flag switches to the admin
   * view.
   *
   * The flags are admin-only; that check lives in the route handler,
   * since it needs the HTTP request.
   */
  async getAllTimeSlots(filters: {
    page?: number;
    limit?: number;
    includePast?: boolean;
    includeUnavailable?: boolean;
  }) {
    const { skip, take, page, limit } = getPaginationParams(filters);

    const { data, total } = await timeSlotRepository.findAllPaginated({
      skip,
      take,
      includePast: filters.includePast ?? false,
      includeUnavailable: filters.includeUnavailable ?? false,
      // One timestamp for the whole request, so the filter and any future
      // response field cannot disagree mid-query.
      now: new Date(),
    });

    return buildPaginatedResponse(data, total, page, limit);
  },

  /**
   * Direct fetch returns the slot whatever its state. A past or unavailable
   * slot is still a real record an admin needs to read — unlike an archived
   * Category/Product, which 404s here. There is no soft-delete flag to hide.
   */
  async getTimeSlotById(id: string) {
    const timeSlot = await timeSlotRepository.findById(id);

    if (!timeSlot) {
      throw new NotFoundError(`Time slot with id "${id}" not found`);
    }

    return timeSlot;
  },

  async createTimeSlot(input: CreateTimeSlotInput) {
    const parsed = createTimeSlotSchema.parse(input);

    // Friendly pre-check in front of @@unique([startTime, endTime]). The
    // constraint is still the real guard against a concurrent duplicate;
    // this exists because Prisma reports P2002 for this index with
    // meta.target undefined, which would surface as a vague "a record
    // with this value already exists".
    await assertWindowFree(parsed.startTime, parsed.endTime);

    return timeSlotRepository.create({
      startTime: parsed.startTime,
      endTime: parsed.endTime,
      maxOrders: parsed.maxOrders,
      isAvailable: parsed.isAvailable,
      displayOrder: parsed.displayOrder,
    });
  },

  async updateTimeSlot(id: string, input: UpdateTimeSlotInput) {
    const parsed = updateTimeSlotSchema.parse(input);

    const existing = await timeSlotRepository.findById(id);
    if (!existing) {
      throw new NotFoundError(`Time slot with id "${id}" not found`);
    }

    // The schema can only compare the two ends when both are supplied.
    // For a partial update we resolve each end against the stored row and
    // re-check, so PATCH { endTime } alone cannot move endTime before the
    // startTime already in the database.
    const startTime = parsed.startTime ?? existing.startTime;
    const endTime = parsed.endTime ?? existing.endTime;

    if (endTime.getTime() <= startTime.getTime()) {
      throw new ValidationError("endTime must be after startTime");
    }

    // Only re-check the window when it actually moved, so a PATCH that
    // touches only maxOrders doesn't conflict with the row itself.
    const windowMoved =
      startTime.getTime() !== existing.startTime.getTime() ||
      endTime.getTime() !== existing.endTime.getTime();

    if (windowMoved) {
      await assertWindowFree(startTime, endTime, id);
    }

    return timeSlotRepository.update(id, {
      startTime: parsed.startTime,
      endTime: parsed.endTime,
      maxOrders: parsed.maxOrders,
      isAvailable: parsed.isAvailable,
      displayOrder: parsed.displayOrder,
    });
  },

  /**
   * The intended way to retire a slot. Idempotent: setting the value it
   * already has is not an error, matching productService.setAvailability.
   */
  async setAvailability(id: string, input: unknown) {
    const { isAvailable } = setTimeSlotAvailabilitySchema.parse(input);

    const existing = await timeSlotRepository.findById(id);
    if (!existing) {
      throw new NotFoundError(`Time slot with id "${id}" not found`);
    }

    return timeSlotRepository.update(id, { isAvailable });
  },

  /**
   * Hard delete, allowed ONLY for a slot no order references. Orders keep a
   * timeSlotId and are never deleted, so removing a booked slot would
   * orphan order history (and the FK would reject it anyway). Callers are
   * pointed at isAvailable: false instead.
   */
  async deleteTimeSlot(id: string) {
    const existing = await timeSlotRepository.findById(id);
    if (!existing) {
      throw new NotFoundError(`Time slot with id "${id}" not found`);
    }

    const orderCount = await timeSlotRepository.countOrders(id);

    if (orderCount > 0) {
      throw new ConflictError(
        `Cannot delete a time slot with ${orderCount} order(s). Set isAvailable to false to stop new bookings instead.`,
      );
    }

    return timeSlotRepository.delete(id);
  },
};

/**
 * Throws ConflictError if another slot already occupies this exact window.
 * `exceptId` lets an update ignore the row being updated.
 */
async function assertWindowFree(
  startTime: Date,
  endTime: Date,
  exceptId?: string,
) {
  const clash = await timeSlotRepository.findByWindow(startTime, endTime);

  if (clash && clash.id !== exceptId) {
    throw new ConflictError(
      `A time slot for ${startTime.toISOString()} - ${endTime.toISOString()} already exists`,
    );
  }
}
