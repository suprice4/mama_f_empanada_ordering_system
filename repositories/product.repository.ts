import { prisma } from "@/lib/prisma";

export const productRepository = {
  async findAll() {
    return prisma.product.findMany({
      orderBy: [
        {
          category: {
            displayOrder: "asc",
          },
        },
        {
          displayOrder: "asc",
        },
      ],
      include: {
        category: true,
      },
    });
  },

  /**
   * The owner's view of the menu: every live product, available or not.
   *
   * Not the same as findMenuProducts, which hides unavailable ones because
   * that is the customer's list. She needs to see the switched-off ones —
   * they are exactly the ones she wants to switch back on.
   */
  async findOwnerMenuProducts() {
    return prisma.product.findMany({
      where: {
        isArchived: false,
        category: { isArchived: false },
      },
      orderBy: [
        { category: { displayOrder: "asc" } },
        { displayOrder: "asc" },
      ],
      include: { category: true },
    });
  },

  async findMenuProducts() {
    return prisma.product.findMany({
      where: {
        isArchived: false,
        isAvailable: true,
        category: {
          isArchived: false,
        },
      },
      orderBy: [
        {
          category: {
            displayOrder: "asc",
          },
        },
        {
          displayOrder: "asc",
        },
      ],
      select: {
        // The cart sends productId to POST /api/orders, so the menu must
        // carry the id. Without it the page renders but nothing can be
        // ordered from it.
        id: true,
        slug: true,
        name: true,
        description: true,
        price: true,
        imageUrl: true,

        category: {
          select: {
            name: true,
            slug: true,
          },
        },
      },
    });
  },

  /**
   * Real database-level pagination: skip/take + filter flags translated
   * into a Prisma `where` clause internally, with the matching count()
   * run concurrently via Promise.all — same pattern as
   * categoryRepository.findAllPaginated, extended for Product's extra
   * filter dimensions (categoryId, isAvailable) on top of isArchived.
   */
  async findAllPaginated(params: {
    skip: number;
    take: number;
    includeArchived: boolean;
    includeUnavailable: boolean;
    categoryId?: string;
  }) {
    const where: {
      isArchived?: boolean;
      isAvailable?: boolean;
      categoryId?: string;
    } = {};

    if (!params.includeArchived) {
      where.isArchived = false;
    }

    if (!params.includeUnavailable) {
      where.isAvailable = true;
    }

    if (params.categoryId) {
      where.categoryId = params.categoryId;
    }

    const [data, total] = await Promise.all([
      prisma.product.findMany({
        where,
        orderBy: [
          {
            category: {
              displayOrder: "asc",
            },
          },
          {
            displayOrder: "asc",
          },
        ],
        include: {
          category: true,
        },
        skip: params.skip,
        take: params.take,
      }),
      prisma.product.count({ where }),
    ]);

    return { data, total };
  },

  async findById(id: string) {
    return prisma.product.findUnique({
      where: {
        id,
      },
      include: {
        category: true,
      },
    });
  },

  async findBySlug(slug: string) {
    return prisma.product.findUnique({
      where: {
        slug,
      },
      include: {
        category: true,
      },
    });
  },

  async create(data: {
    categoryId: string;
    slug: string;
    name: string;
    description?: string;
    price: number;
    imageUrl?: string;
    displayOrder?: number;
  }) {
    return prisma.product.create({
      data,
    });
  },

  async update(
    id: string,
    data: {
      categoryId?: string;
      slug?: string;
      name?: string;
      description?: string;
      price?: number;
      imageUrl?: string;
      displayOrder?: number;
      isAvailable?: boolean;
      isArchived?: boolean;
    }
  ) {
    return prisma.product.update({
      where: {
        id,
      },
      data,
    });
  },
};