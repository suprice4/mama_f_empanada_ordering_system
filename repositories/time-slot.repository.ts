import { prisma } from "@/lib/prisma";

export const timeSlotRepository = {
  /**
   * DB-level pagination: skip/take plus the filter flags translated into a
   * Prisma `where`, with the matching count() run concurrently — same
   * pattern as productRepository.findAllPaginated.
   *
   * `now` is passed in rather than read here so the service owns the clock
   * (one timestamp per request, and testable).
   */
  async findAllPaginated(params: {
    skip: number;
    take: number;
    includePast: boolean;
    includeUnavailable: boolean;
    now: Date;
  }) {
    const where: {
      isAvailable?: boolean;
      startTime?: { gt: Date };
    } = {};

    if (!params.includeUnavailable) {
      where.isAvailable = true;
    }

    // "Future" means the window has not started yet. Slots are one-off
    // dated windows, so this is a plain instant comparison.
    if (!params.includePast) {
      where.startTime = { gt: params.now };
    }

    const [data, total] = await Promise.all([
      prisma.timeSlot.findMany({
        where,
        orderBy: [{ displayOrder: "asc" }, { startTime: "asc" }],
        skip: params.skip,
        take: params.take,
      }),
      prisma.timeSlot.count({ where }),
    ]);

    return { data, total };
  },

  async findById(id: string) {
    return prisma.timeSlot.findUnique({
      where: { id },
    });
  },

  /**
   * Looks up a slot by its exact window, backing the @@unique([startTime,
   * endTime]) constraint with a friendly pre-check in the service. The
   * constraint stays the real guard — this only improves the error.
   */
  async findByWindow(startTime: Date, endTime: Date) {
    return prisma.timeSlot.findUnique({
      where: {
        startTime_endTime: { startTime, endTime },
      },
    });
  },

  /**
   * How many orders reference this slot, in any status. Used to decide
   * whether a slot may be hard deleted; CANCELLED orders still count,
   * since deleting the slot would break their history.
   */
  async countOrders(id: string) {
    return prisma.order.count({
      where: { timeSlotId: id },
    });
  },

  /**
   * How many slots are still bookable: future and switched on. The same
   * condition the public list uses, as a plain count for the rollover
   * job's report.
   */
  async countBookable(now: Date) {
    return prisma.timeSlot.count({
      where: { isAvailable: true, startTime: { gt: now } },
    });
  },

  /**
   * The furthest-out bookable slot, or null if there are none. The job
   * turns this into a runway in days — the number that says how long the
   * shop has before checkout goes empty.
   */
  async findLastBookable(now: Date) {
    return prisma.timeSlot.findFirst({
      where: { isAvailable: true, startTime: { gt: now } },
      orderBy: { startTime: "desc" },
      select: { id: true, startTime: true, endTime: true },
    });
  },

  async create(data: {
    startTime: Date;
    endTime: Date;
    maxOrders: number;
    isAvailable?: boolean;
    displayOrder?: number;
  }) {
    return prisma.timeSlot.create({ data });
  },

  async update(
    id: string,
    data: {
      startTime?: Date;
      endTime?: Date;
      maxOrders?: number;
      isAvailable?: boolean;
      displayOrder?: number;
    },
  ) {
    return prisma.timeSlot.update({
      where: { id },
      data,
    });
  },

  async delete(id: string) {
    return prisma.timeSlot.delete({
      where: { id },
    });
  },
};
