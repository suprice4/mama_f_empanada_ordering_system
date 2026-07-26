import { prisma } from "@/lib/prisma";
import { orderRepository } from "@/repositories/order.repository";
import { productService } from "@/services/product.service";
import { generateOrderNumber } from "@/lib/order-number";
import { toNumber, round2 } from "@/lib/money";
import { NotFoundError, ValidationError, ConflictError } from "@/lib/errors";
import { getPaginationParams, buildPaginatedResponse } from "@/lib/pagination";
import { createOrderSchema } from "@/validations/order.validation";
import type { OrderStatus, OrderType } from "@/lib/generated/prisma/client";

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

    const itemsWithPricing = await Promise.all(
      input.items.map(async (item) => {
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

      return orderRepository.createOrderWithItems(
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
    });

    return order;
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
    return buildPaginatedResponse(data, total, page, limit);
  },

  async getOrderById(id: string) {
    const order = await orderRepository.findById(id);
    if (!order) {
      throw new NotFoundError("Order not found");
    }
    return order;
  },

  async getOrderByOrderNumber(orderNumber: string) {
    const order = await orderRepository.findByOrderNumber(orderNumber);
    if (!order) {
      throw new NotFoundError("Order not found");
    }
    return order;
  },
};