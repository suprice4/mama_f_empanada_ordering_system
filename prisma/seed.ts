import { prisma } from "@/lib/prisma";

async function main() {
  const category = await prisma.category.upsert({
    where: {
      slug: "empanadas",
    },
    update: {},
    create: {
      name: "Empanadas",
      slug: "empanadas",
      displayOrder: 1,
    },
  });

  await prisma.product.upsert({
    where: {
      slug: "chicken-empanada-box-10",
    },
    update: {},
    create: {
      categoryId: category.id,
      slug: "chicken-empanada-box-10",
      name: "Chicken Empanada",
      description: "Box of 10",
      price: "450.00",
      displayOrder: 1,
    },
  });

  await prisma.product.upsert({
    where: {
      slug: "ham-cheese-box-10",
    },
    update: {},
    create: {
      categoryId: category.id,
      slug: "ham-cheese-box-10",
      name: "Ham & Cheese",
      description: "Box of 10",
      price: "450.00",
      displayOrder: 2,
    },
  });

  console.log("✅ Database seeded.");
}

main()
  .catch(console.error)
  .finally(async () => {
    await prisma.$disconnect();
  });