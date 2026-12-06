import { NextRequest } from "next/server";
import { paymentService } from "@/services/payment.service";
import { orderIdParamSchema } from "@/validations/order.validation";
import { successResponse } from "@/lib/api-response";
import { handleApiError } from "@/lib/errors";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// PATCH /api/orders/[id]/payment/verify
//
// ADMIN action: the owner found the payment in her GCash and accepts it.
// Marks the payment VERIFIED and moves the order to CONFIRMED.
//
// No body. Verifying an already-verified payment is a 409 rather than a
// silent no-op, so a double tap on the Telegram button is visible.
//
// TODO(task 5): ADMIN ONLY — this confirms money was received.
export async function PATCH(_request: NextRequest, { params }: RouteParams) {
  try {
    const { id } = orderIdParamSchema.parse(await params);
    const order = await paymentService.verify(id);
    return successResponse(order);
  } catch (error) {
    return handleApiError(error);
  }
}
