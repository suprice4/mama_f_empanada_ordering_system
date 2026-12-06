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

/**
 * Admin status change. The destination must be a real OrderStatus; whether
 * the move is LEGAL from the order's current status is decided by
 * lib/order-status.ts, which also needs the order's type and payment
 * method and so can only run in the service.
 */
export const updateOrderStatusSchema = z.object({
  status: z.enum(OrderStatus, { error: "status must be a valid order status" }),
});

/**
 * The customer submitting their GCash reference.
 *
 * Uppercased so uniqueness is case-insensitive: "abc123" and "ABC123" must
 * not be able to claim the same payment twice. Real GCash references are
 * numeric, so this costs nothing in practice.
 */
export const submitPaymentReferenceSchema = z.object({
  referenceNumber: z
    .string()
    .trim()
    .toUpperCase()
    .min(6, "referenceNumber must be at least 6 characters")
    .max(30, "referenceNumber must be at most 30 characters")
    .regex(
      /^[A-Z0-9-]+$/,
      "referenceNumber may contain only letters, numbers and hyphens",
    ),
  proofImageUrl: z.string().url("proofImageUrl must be a valid URL").optional(),
});

/**
 * Admin rejecting a submitted reference. The reason is optional but
 * strongly encouraged — without it the customer has nothing to act on and
 * will resubmit the same wrong number.
 */
export const rejectPaymentSchema = z.object({
  rejectionReason: z
    .string()
    .trim()
    .min(3, "rejectionReason must be at least 3 characters")
    .max(200, "rejectionReason must be at most 200 characters")
    .optional(),
});

export const orderIdParamSchema = z.object({
  id: z.string().uuid(),
});

/**
 * Customer-facing order number, e.g. "MFE-000001". Padded to 6 digits by
 * generateOrderNumber but allowed to grow past that, so the bound is a
 * minimum. Validating the format means obvious junk is a 400 and never
 * reaches the database as a lookup.
 */
export const orderNumberParamSchema = z.object({
  orderNumber: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^MFE-\d{6,}$/, "orderNumber must look like MFE-000001"),
});

export const orderQuerySchema = paginationQuerySchema.extend({
  status: z.enum(OrderStatus).optional(),
  orderType: z.enum(OrderType).optional(),
});

export type OrderItemInput = z.infer<typeof orderItemInputSchema>;
export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type OrderIdParam = z.infer<typeof orderIdParamSchema>;
export type OrderQuery = z.infer<typeof orderQuerySchema>;
export type OrderNumberParam = z.input<typeof orderNumberParamSchema>;
export type UpdateOrderStatusInput = z.infer<typeof updateOrderStatusSchema>;
export type SubmitPaymentReferenceInput = z.input<
  typeof submitPaymentReferenceSchema
>;
export type RejectPaymentInput = z.input<typeof rejectPaymentSchema>;