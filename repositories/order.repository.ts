import { prisma } from "@/lib/prisma";
import type {
  OrderStatus,
  OrderType,
  PaymentMethod,
  Prisma,
  TimeSlot,
} from "@/lib/generated/prisma/client";

/**
 * Transaction client type — same shape Prisma passes into the callback
 * form of `prisma.$transaction(async (tx) => { ... })`.
 */
type PrismaTransactionClient = Prisma.TransactionClient;

export const orderRepository = {
  /**
   * Locks the TimeSlot row (SELECT ... FOR UPDATE) so that concurrent
   * order-creation transactions attempting to book the SAME slot are
   * serialized against each other. This is the actual fix for the
   * overbooking race — plain reads (findTimeSlotById) do NOT provide
   * this guarantee under Postgres's default READ COMMITTED isolation.
   *
   * Only meaningful inside a transaction (a FOR UPDATE lock taken
   * outside a transaction is released immediately after the query),
   * so `tx` is required here, unlike the other primitives below.
   */
  async lockTimeSlotForUpdate(
    id: string,
    tx: PrismaTransactionClient
  ): Promise<TimeSlot | null> {
    const rows = await tx.$queryRaw<TimeSlot[]>`
      SELECT * FROM "TimeSlot" WHERE id = ${id} FOR UPDATE
    `;
    return rows[0] ?? null;
  },

  /**
   * Plain (non-locking) read. Fine for anywhere you just need to display
   * or check a time slot outside the booking-critical path.
   */
  async findTimeSlotById(
    id: string,
    tx?: PrismaTransactionClient
  ): Promise<TimeSlot | null> {
    const client = tx ?? prisma;
    return client.timeSlot.findUnique({ where: { id } });
  },

  /**
   * Excludes CANCELLED orders — a cancelled order shouldn't count against
   * capacity. Must be called with the same `tx` as the capacity check's
   * lock for the race-condition fix to hold; calling it standalone
   * (tx omitted) is only safe for non-critical reads (e.g. admin dashboards).
   */
  async countActiveOrdersForTimeSlot(
    timeSlotId: string,
    tx?: PrismaTransactionClient
  ): Promise<number> {
    const client = tx ?? prisma;
    return client.order.count({
      where: {
        timeSlotId,
        status: { not: "CANCELLED" },
      },
    });
  },

  async createOrderWithItems(
    data: {
      orderNumber: string;
      customerName: string;
      customerPhone: string;
      deliveryAddress?: string;
      orderType: OrderType;
      timeSlotId: string;
      paymentMethod: PaymentMethod;
      totalAmount: number;
      items: { productId: string; quantity: number; price: number }[];
    },
    tx?: PrismaTransactionClient
  ) {
    // No explicit return type: the annotation `Promise<Order>` would discard
    // the `include` below, leaving callers unable to see items/timeSlot.
    const client = tx ?? prisma;
    return client.order.create({
      data: {
        orderNumber: data.orderNumber,
        customerName: data.customerName,
        customerPhone: data.customerPhone,
        deliveryAddress: data.deliveryAddress,
        orderType: data.orderType,
        paymentMethod: data.paymentMethod,
        totalAmount: data.totalAmount,
        timeSlotId: data.timeSlotId,
        items: {
          create: data.items.map((item) => ({
            productId: item.productId,
            quantity: item.quantity,
            price: item.price,
          })),
        },
      },
      include: {
        items: { include: { product: { select: { name: true } } } },
        timeSlot: true,
      },
    });
  },

  /**
   * Same pagination convention as categoryRepository/productRepository:
   * skip/take + where filters, count() run concurrently via Promise.all.
   */
  async findAllPaginated(params: {
    skip: number;
    take: number;
    status?: OrderStatus;
    orderType?: OrderType;
  }) {
    const where: { status?: OrderStatus; orderType?: OrderType } = {};
    if (params.status) where.status = params.status;
    if (params.orderType) where.orderType = params.orderType;

    const [data, total] = await Promise.all([
      prisma.order.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: params.skip,
        take: params.take,
        include: {
          items: { include: { product: { select: { name: true } } } },
          timeSlot: true,
          payment: true,
        },
      }),
      prisma.order.count({ where }),
    ]);

    return { data, total };
  },

  async findById(id: string) {
    return prisma.order.findUnique({
      where: { id },
      include: {
        items: { include: { product: { select: { name: true } } } },
        timeSlot: true,
        payment: true,
      },
    });
  },

  async findByOrderNumber(orderNumber: string) {
    return prisma.order.findUnique({
      where: { orderNumber },
      include: {
        items: { include: { product: { select: { name: true } } } },
        timeSlot: true,
        payment: true,
      },
    });
  },
};