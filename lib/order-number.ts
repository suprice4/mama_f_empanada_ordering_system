import { prisma } from "@/lib/prisma";

export async function generateOrderNumber(): Promise<string> {
  const counter = await prisma.orderCounter.upsert({
    where: { id: "default" },
    create: { id: "default", lastNumber: 1 },
    update: { lastNumber: { increment: 1 } },
  });

  return `MFE-${counter.lastNumber.toString().padStart(6, "0")}`;
}