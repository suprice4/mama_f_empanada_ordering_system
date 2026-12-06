/**
 * Shared teardown for the verification scripts.
 *
 * An Order is the parent of OrderItem, and of Payment which is itself the
 * parent of PaymentAttempt. None of those relations declares `onDelete`, so
 * Prisma's default for a required relation applies: Restrict. Deleting the
 * order first therefore fails with a foreign key violation (P2003).
 *
 * This existed as copy-pasted cleanup in two scripts, and when task 3 began
 * creating a Payment row inside the order transaction both copies silently
 * became wrong: the assertions still passed, then teardown threw and left
 * throwaway orders behind. The next script to run picked up the leftover
 * slot and failed for an unrelated-looking reason ("fully booked").
 *
 * So it lives in one place now. Children first, deepest first.
 */
import { prisma } from "../lib/prisma";

export async function deleteOrdersDeep(orderIds: string[]): Promise<void> {
  if (orderIds.length === 0) return;

  const payments = await prisma.payment.findMany({
    where: { orderId: { in: orderIds } },
    select: { id: true },
  });
  const paymentIds = payments.map((p) => p.id);

  await prisma.paymentAttempt.deleteMany({ where: { paymentId: { in: paymentIds } } });
  await prisma.payment.deleteMany({ where: { id: { in: paymentIds } } });
  await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
  await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
}

/** Removes a throwaway slot and every order on it. */
export async function deleteSlotDeep(timeSlotId: string): Promise<void> {
  const orders = await prisma.order.findMany({
    where: { timeSlotId },
    select: { id: true },
  });
  await deleteOrdersDeep(orders.map((o) => o.id));
  await prisma.timeSlot.deleteMany({ where: { id: timeSlotId } });
}
