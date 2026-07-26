import { z } from "zod";
import { OrderType, PaymentMethod, OrderStatus } from "@/lib/generated/prisma/enums";
import { paginationQuerySchema } from "@/lib/pagination";

export const orderItemInputSchema = z.object({
  productId: z.string().uuid(),
  quantity: z.number().int().positive().min(1),
});

export const createOrderSchema = z
  .object({
    customerName: z.string().trim().min(2).max(100),
    customerPhone: z.string().trim().min(7).max(20),
    orderType: z.enum(OrderType),
    deliveryAddress: z.string().trim().optional(),
    timeSlotId: z.string().uuid(),
    paymentMethod: z.enum(PaymentMethod),
    items: z.array(orderItemInputSchema).min(1),
  })
  .refine(
    (data) =>
      data.orderType !== "DELIVERY" ||
      (!!data.deliveryAddress && data.deliveryAddress.trim().length > 0),
    {
      message: "deliveryAddress is required when orderType is DELIVERY",
      path: ["deliveryAddress"],
    }
  );

export const orderIdParamSchema = z.object({
  id: z.string().uuid(),
});

export const orderQuerySchema = paginationQuerySchema.extend({
  status: z.enum(OrderStatus).optional(),
  orderType: z.enum(OrderType).optional(),
});

export type OrderItemInput = z.infer<typeof orderItemInputSchema>;
export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type OrderIdParam = z.infer<typeof orderIdParamSchema>;
export type OrderQuery = z.infer<typeof orderQuerySchema>;