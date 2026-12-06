import { orderService } from "@/services/order.service";
import { orderNumberParamSchema } from "@/validations/order.validation";
import { successResponse } from "@/lib/api-response";
import { handleApiError } from "@/lib/errors";
import { consumeRateLimit } from "@/lib/rate-limit";

// GET /api/orders/track/[orderNumber]
//
// PUBLIC and unauthenticated: a customer tracks an order with nothing but
// the number on their receipt.
//
// Order numbers are sequential, so this endpoint must be assumed to be
// enumerable — anyone can walk MFE-000001 upward. It therefore serves the
// allow-listed public shape from getPublicOrderByOrderNumber, which never
// contains customerName, customerPhone or deliveryAddress.
//
// Do not "improve" this to return the full order. For the admin view use
// GET /api/orders/[id], which will be behind auth in task 5.
//
// Rate-limited: the PII-free shape stops the data leak, but sequential
// order numbers still make bulk enumeration a way to measure order volume.
export async function GET(
  request: Request,
  { params }: { params: Promise<{ orderNumber: string }> },
) {
  try {
    await consumeRateLimit(request, "trackOrder");

    const { orderNumber } = orderNumberParamSchema.parse(await params);
    const order = await orderService.getPublicOrderByOrderNumber(orderNumber);
    return successResponse(order);
  } catch (error) {
    return handleApiError(error);
  }
}
