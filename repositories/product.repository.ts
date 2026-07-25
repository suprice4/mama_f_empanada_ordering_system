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