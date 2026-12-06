import "dotenv/config";
import { prisma } from "@/lib/prisma";
import { orderService } from "@/services/order.service";
import { deleteSlotDeep } from "./_cleanup-helpers";

async function main() {
  console.log("=== Setting up a throwaway TimeSlot (maxOrders = 2) ===");
  const timeSlot = await prisma.timeSlot.create({
    data: {
      startTime: new Date(Date.now() + 3600_000),
      endTime: new Date(Date.now() + 7200_000),
      maxOrders: 2,
      isAvailable: true,
    },
  });
  console.log("Created TimeSlot:", timeSlot.id);

  const product = await prisma.product.findFirst({
    where: { isAvailable: true, isArchived: false },
  });
  if (!product) {
    throw new Error(
      "No available, non-archived product found — seed at least one product before running this script."
    );
  }
  console.log("Using Product:", product.id, product.name, product.price);

  const basePayload = {
    customerName: "Test Customer",
    customerPhone: "09171234567",
    orderType: "PICKUP" as const,
    timeSlotId: timeSlot.id,
    paymentMethod: "COD" as const,
    items: [{ productId: product.id, quantity: 2 }],
  };

  console.log("\n=== Creating order #1 (should succeed) ===");
  const order1 = await orderService.createOrder(basePayload);
  console.log("SUCCESS — orderNumber:", order1.orderNumber, "| totalAmount:", order1.totalAmount);

  console.log("\n=== Creating order #2 (should succeed — fills maxOrders=2) ===");
  const order2 = await orderService.createOrder(basePayload);
  console.log("SUCCESS — orderNumber:", order2.orderNumber, "| totalAmount:", order2.totalAmount);

  console.log("\n=== Creating order #3 (should FAIL — slot at capacity) ===");
  try {
    await orderService.createOrder(basePayload);
    console.log("FAILURE — expected a ConflictError but the order was created!");
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    const name = err instanceof Error ? err.constructor.name : "unknown";
    console.log(`SUCCESS — rejected as expected. Error type: ${name}, message: "${message}"`);
  }

  console.log("\n=== Cleaning up ===");
  // Orders now carry a Payment row, created inside the order transaction,
  // so the slot and everything hanging off it comes down together.
  await deleteSlotDeep(timeSlot.id);
  console.log("Cleanup complete.");
}

main()
  .catch((err) => {
    console.error("SCRIPT FAILED:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });