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
};