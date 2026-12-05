import "dotenv/config";
import { prisma } from "@/lib/prisma";

async function main() {
  const timeSlot = await prisma.timeSlot.create({
    data: {
      startTime: new Date(Date.now() + 3600_000),
      endTime: new Date(Date.now() + 7200_000),
      maxOrders: 5,
      isAvailable: true,
    },
  });
  console.log("Created TimeSlot:", timeSlot.id);
}

main().finally(() => prisma.$disconnect());