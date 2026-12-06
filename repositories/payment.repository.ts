import { prisma } from "@/lib/prisma";
import type {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
} from "@/lib/generated/prisma/client";

type PrismaTransactionClient = Prisma.TransactionClient;

export const paymentRepository = {
  /**
   * Created alongside the Order, inside the same transaction, so an order
   * never exists without its payment row.
   */
  async createForOrder(
    data: {
      orderId: string;
      amount: number;
      method: PaymentMethod;
    },
    tx?: PrismaTransactionClient,
  ) {
    const client = tx ?? prisma;
    return client.payment.create({ data });
  },

  /**
   * The payment row only. Attempts are NOT included: no caller of this
   * needs them, and the payment flows call it on every request, so the
   * join would be pure waste. The history is fetched explicitly by
   * listAttempts when it is actually wanted.
   */
  async findByOrderId(orderId: string, tx?: PrismaTransactionClient) {
    const client = tx ?? prisma;
    return client.payment.findUnique({
      where: { orderId },
    });
  },

  /**
   * Backs the friendly duplicate-reference check in the service. The
   * @unique on Payment.referenceNumber remains the real guard against a
   * concurrent claim; Prisma reports that violation as P2002 with
   * meta.target undefined, which would otherwise surface as a vague
   * "a record with this value already exists".
   */
  async findByReferenceNumber(
    referenceNumber: string,
    tx?: PrismaTransactionClient,
  ) {
    const client = tx ?? prisma;
    return client.payment.findUnique({
      where: { referenceNumber },
      select: { id: true, orderId: true, status: true },
    });
  },

  async update(
    id: string,
    data: {
      status?: PaymentStatus;
      referenceNumber?: string | null;
      proofImageUrl?: string | null;
      rejectionReason?: string | null;
    },
    tx?: PrismaTransactionClient,
  ) {
    const client = tx ?? prisma;
    return client.payment.update({ where: { id }, data });
  },

  /**
   * Appends to the audit trail. One row per reference the customer
   * submits, never updated in place except to record the review outcome.
   */
  async createAttempt(
    data: {
      paymentId: string;
      referenceNumber: string;
      proofImageUrl?: string;
    },
    tx?: PrismaTransactionClient,
  ) {
    const client = tx ?? prisma;
    return client.paymentAttempt.create({ data });
  },

  async findLatestAttempt(paymentId: string, tx?: PrismaTransactionClient) {
    const client = tx ?? prisma;
    return client.paymentAttempt.findFirst({
      where: { paymentId },
      orderBy: { createdAt: "desc" },
    });
  },

  async reviewAttempt(
    id: string,
    data: { status: PaymentStatus; rejectionReason?: string | null },
    tx?: PrismaTransactionClient,
  ) {
    const client = tx ?? prisma;
    return client.paymentAttempt.update({
      where: { id },
      data: { ...data, reviewedAt: new Date() },
    });
  },

  async listAttempts(paymentId: string) {
    return prisma.paymentAttempt.findMany({
      where: { paymentId },
      orderBy: { createdAt: "asc" },
    });
  },
};

/**
 * Status writes live here rather than in orderRepository.update because
 * the payment flows change the order's status and paymentStatus together,
 * inside one transaction.
 */
export const orderStatusRepository = {
  async updateStatus(
    id: string,
    data: { status?: OrderStatus; paymentStatus?: PaymentStatus },
    tx?: PrismaTransactionClient,
  ) {
    const client = tx ?? prisma;
    return client.order.update({
      where: { id },
      data,
      include: {
        items: { include: { product: { select: { name: true } } } },
        timeSlot: true,
        payment: true,
      },
    });
  },
};
