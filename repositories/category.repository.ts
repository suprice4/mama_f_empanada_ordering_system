import { prisma } from "@/lib/prisma";

export const categoryRepository = {
  async findAll() {
    return prisma.category.findMany({
      orderBy: {
        displayOrder: "asc",
      },
    });
  },

  async findActive() {
    return prisma.category.findMany({
      where: {
        isArchived: false,
      },
      orderBy: {
        displayOrder: "asc",
      },
    });
  },

  /**
   * Real database-level pagination: skip/take + isArchived filter,
   * with the matching count() run concurrently via Promise.all so we
   * only pay for one round-trip's worth of latency instead of two
   * sequential queries.
   */
  async findAllPaginated(params: {
    skip: number;
    take: number;
    includeArchived: boolean;
  }) {
    const where = params.includeArchived ? {} : { isArchived: false };

    const [data, total] = await Promise.all([
      prisma.category.findMany({
        where,
        orderBy: {
          displayOrder: "asc",
        },
        skip: params.skip,
        take: params.take,
      }),
      prisma.category.count({ where }),
    ]);

    return { data, total };
  },

  async findById(id: string) {
    return prisma.category.findUnique({
      where: {
        id,
      },
    });
  },

  async create(data: {
    name: string;
    slug: string;
    displayOrder?: number;
  }) {
    return prisma.category.create({
      data,
    });
  },

  async update(
    id: string,
    data: {
      name?: string;
      slug?: string;
      displayOrder?: number;
      isArchived?: boolean;
    }
  ) {
    return prisma.category.update({
      where: {
        id,
      },
      data,
    });
  },

  /**
   * Atomic batch update of displayOrder for multiple categories.
   * Wrapped in prisma.$transaction() so all updates commit together
   * or none do — no partially-reordered state if one update fails
   * partway through the batch.
   */
  async updateDisplayOrders(
    items: { id: string; displayOrder: number }[]
  ) {
    return prisma.$transaction(
      items.map((item) =>
        prisma.category.update({
          where: {
            id: item.id,
          },
          data: {
            displayOrder: item.displayOrder,
          },
        })
      )
    );
  },
};