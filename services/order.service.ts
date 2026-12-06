import { prisma } from "@/lib/prisma";
import { orderRepository } from "@/repositories/order.repository";
import {
  paymentRepository,
  orderStatusRepository,
} from "@/repositories/payment.repository";
import { assertTransition, allowedNextStatuses } from "@/lib/order-status";
import { productService } from "@/services/product.service";
import { generateOrderNumber } from "@/lib/order-number";
import { toNumber, round2 } from "@/lib/money";
import { NotFoundError, ValidationError, ConflictError } from "@/lib/errors";
import { getPaginationParams, buildPaginatedResponse } from "@/lib/pagination";
import {
  createOrderSchema,
  updateOrderStatusSchema,
} from "@/validations/order.validation";
import type { OrderStatus, OrderType } from "@/lib/generated/prisma/client";

type OrderWithRelations = NonNullable<
  Awaited<ReturnType<typeof orderRepository.findById>>
>;

/**
 * Admin/internal order shape. Every Decimal (totalAmount, each item's
 * price, the payment amount) is converted with toNumber at this response
 * boundary, so a Prisma Decimal instance never reaches JSON.serialize —
 * where it would come out as an object, not a number.
 *
 * No round2 here: these values were already rounded when the order was
 * priced. round2 is only for multi-item sums.
 */
function toOrderResponse<
  TItem extends { price: unknown },
  TPayment extends { amount: unknown },
  T extends {
    totalAmount: unknown;
    items: TItem[];
    payment?: TPayment | null;
  },
>(order: T) {
  const base = {
    ...order,
    totalAmount: toNumber(order.totalAmount),
    items: order.items.map((item) => ({
      ...item,
      price: toNumber(item.price),
    })),
  };

  // Only rewrite `payment` when the caller actually loaded it. The create
  // path includes items and timeSlot but not payment, and spreading a
  // `payment: null` onto that response would invent a field the POST
  // response never had.
  return order.payment
    ? { ...base, payment: { ...order.payment, amount: toNumber(order.payment.amount) } }
    : base;
}

/**
 * PUBLIC tracking shape — the ONLY shape safe to serve unauthenticated.
 *
 * Order numbers are sequential (MFE-000001, MFE-000002, ...), so anyone
 * can walk the range. This shape is therefore built by allow-list, never
 * by deleting fields from the full order: customerName, customerPhone and
 * deliveryAddress are never included, so a future schema field cannot
 * leak in by accident.
 *
 * What a tracking page still needs is here — where the order stands, what
 * was ordered, what it costs, and when to collect it.
 */
function toPublicOrderResponse(order: OrderWithRelations) {
  return {
    orderNumber: order.orderNumber,
    status: order.status,
    orderType: order.orderType,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    totalAmount: toNumber(order.totalAmount),
    estimatedReadyAt: order.estimatedReadyAt,
    createdAt: order.createdAt,
    timeSlot: order.timeSlot
      ? {
          startTime: order.timeSlot.startTime,
          endTime: order.timeSlot.endTime,
        }
      : null,
    items: order.items.map((item) => ({
      name: item.product.name,
      quantity: item.quantity,
      price: toNumber(item.price),
    })),
  };
}

export const orderService = {
  /**
   * Creates an order atomically with respect to time-slot capacity.
   *
   * Sequencing (see accompanying reasoning in chat for why):
   *  1. Parse + validate input.
   *  2. Validate every product and snapshot its CURRENT price — outside
   *     the transaction, since Product has no concurrency-critical
   *     stock counter in this schema.
   *  3. Compute totalAmount from snapshotted prices.
   *  4. Open the transaction:
   *       a. Lock the TimeSlot row (FOR UPDATE) — this is what actually
   *          prevents two customers from booking the last slot at once.
   *       b. 404 if missing, 400 if not isAvailable.
   *       c. Count active (non-CANCELLED) orders for the slot, under
   *          the same tx/lock — 409 if at or over maxOrders.
   *       d. Generate the order number (own internal atomicity, not
   *          part of this tx's guarantee — see reasoning in chat).
   *       e. Create the Order + OrderItems.
   */
  async createOrder(rawInput: unknown) {
    const input = createOrderSchema.parse(rawInput);

    // Merge duplicate product lines BEFORE pricing. A client can send the
    // same productId twice (e.g. the cart appended instead of incrementing).
    // Left alone that produces two OrderItem rows for one product, so the
    // receipt and the Telegram message double-list it. Merging first means
    // one row per product, and the total is computed from the summed
    // quantity rather than from two half-lines.
    const mergedQuantities = new Map<string, number>();
    for (const item of input.items) {
      mergedQuantities.set(
        item.productId,
        (mergedQuantities.get(item.productId) ?? 0) + item.quantity,
      );
    }

    const itemsWithPricing = await Promise.all(
      [...mergedQuantities].map(async ([productId, quantity]) => {
        const item = { productId, quantity };
        const product = await productService.getProductById(item.productId);

        if (!product.isAvailable) {
          throw new ValidationError(
            `Product ${product.name} is currently unavailable`
          );
        }

        const price = round2(toNumber(product.price));
        return {
          productId: item.productId,
          quantity: item.quantity,
          price,
        };
      })
    );

    const totalAmount = round2(
      itemsWithPricing.reduce(
        (sum, item) => sum + item.price * item.quantity,
        0
      )
    );

    const order = await prisma.$transaction(async (tx) => {
      const timeSlot = await orderRepository.lockTimeSlotForUpdate(
        input.timeSlotId,
        tx
      );

      if (!timeSlot) {
        throw new NotFoundError("Time slot not found");
      }
      if (!timeSlot.isAvailable) {
        throw new ValidationError("This time slot is not available for booking");
      }

      const activeCount = await orderRepository.countActiveOrdersForTimeSlot(
        timeSlot.id,
        tx
      );
      if (activeCount >= timeSlot.maxOrders) {
        throw new ConflictError("This time slot is fully booked");
      }

      const orderNumber = await generateOrderNumber();

      const createdOrder = await orderRepository.createOrderWithItems(
        {
          orderNumber,
          customerName: input.customerName,
          customerPhone: input.customerPhone,
          deliveryAddress: input.deliveryAddress,
          orderType: input.orderType,
          timeSlotId: timeSlot.id,
          paymentMethod: input.paymentMethod,
          totalAmount,
          items: itemsWithPricing,
        },
        tx
      );

      // Every order gets its Payment row here, in the same transaction, so
      // an order can never exist without one — the GCash flow would
      // otherwise have to create it lazily and handle the missing case on
      // every read. COD rows simply stay PENDING until collection, with a
      // null referenceNumber.
      await paymentRepository.createForOrder(
        {
          orderId: createdOrder.id,
          amount: totalAmount,
          method: input.paymentMethod,
        },
        tx
      );

      return createdOrder;
    });

    return toOrderResponse(order);
  },

  /**
   * NOTE: Order has no isArchived field, unlike Category/Product. This is
   * intentional, not an oversight — orders are an immutable transactional
   * record (needed for accounting, support, and dispute resolution), not a
   * catalog entry meant to be hidden once stale. Cancelling an order changes
   * its `status` to CANCELLED but does NOT remove it from being fetchable
   * here or in getAllOrders — every order, in every status, stays visible.
   */
  async getAllOrders(filters: {
    page?: number;
    limit?: number;
    status?: OrderStatus;
    orderType?: OrderType;
  }) {
    const { skip, take, page, limit } = getPaginationParams(filters);
    const { data, total } = await orderRepository.findAllPaginated({
      skip,
      take,
      status: filters.status,
      orderType: filters.orderType,
    });
    return buildPaginatedResponse(
      data.map(toOrderResponse),
      total,
      page,
      limit,
    );
  },

  async getOrderById(id: string) {
    const order = await orderRepository.findById(id);
    if (!order) {
      throw new NotFoundError("Order not found");
    }
    return toOrderResponse(order);
  },

  /**
   * Full order, including customer PII. Admin/internal only — do NOT wire
   * this to an unauthenticated route. Public tracking must use
   * getPublicOrderByOrderNumber instead.
   */
  async getOrderByOrderNumber(orderNumber: string) {
    const order = await orderRepository.findByOrderNumber(orderNumber);
    if (!order) {
      throw new NotFoundError("Order not found");
    }
    return toOrderResponse(order);
  },

  /**
   * Admin status change. The destination is validated as a real status by
   * Zod; whether the move is LEGAL is decided by lib/order-status.ts,
   * which needs the order's current status, type and payment method.
   *
   * Payment-driven moves (verify / reject) do NOT come through here —
   * they live in paymentService, which updates the payment and the order
   * together in one transaction.
   *
   * ADMIN ONLY — enforced at the route, not here. Services stay callable
   * from scripts and from task 4's Telegram handler, which authenticates
   * by its own webhook secret rather than a user session.
   */
  async updateOrderStatus(id: string, rawInput: unknown) {
    const { status } = updateOrderStatusSchema.parse(rawInput);

    const order = await orderRepository.findById(id);
    if (!order) {
      throw new NotFoundError("Order not found");
    }

    assertTransition({
      from: order.status,
      to: status,
      orderType: order.orderType,
      paymentMethod: order.paymentMethod,
    });

    const updated = await orderStatusRepository.updateStatus(id, { status });
    return toOrderResponse(updated);
  },

  /**
   * Which statuses this order could move to right now. Task 4's Telegram
   * buttons are built from this, so the bot cannot offer a move that
   * updateOrderStatus would then reject.
   */
  async getAllowedNextStatuses(id: string) {
    const order = await orderRepository.findById(id);
    if (!order) {
      throw new NotFoundError("Order not found");
    }

    return {
      orderNumber: order.orderNumber,
      status: order.status,
      allowedNextStatuses: allowedNextStatuses(
        order.status,
        order.orderType,
        order.paymentMethod,
      ),
    };
  },

  /**
   * Backs the public tracking endpoint. Returns the PII-free shape, so
   * walking the sequential order numbers yields no customer data.
   */
  async getPublicOrderByOrderNumber(orderNumber: string) {
    const order = await orderRepository.findByOrderNumber(orderNumber);
    if (!order) {
      throw new NotFoundError("Order not found");
    }
    return toPublicOrderResponse(order);
  },
};