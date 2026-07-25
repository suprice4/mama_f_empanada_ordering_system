import { prisma } from "../lib/prisma";

async function main() {
  const category = await prisma.category.create({
    data: {
      name: "Test Category",
      displayOrder: 1,
    },
  });

  console.log(category);
}

main()
  .catch(console.error)
  .finally(async () => {
    await prisma.$disconnect();
  });