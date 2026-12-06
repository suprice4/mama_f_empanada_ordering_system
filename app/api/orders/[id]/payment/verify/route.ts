import { NextRequest } from "next/server";
import { paymentService } from "@/services/payment.service";
import { orderIdParamSchema } from "@/validations/order.validation";
import { successResponse } from "@/lib/api-response";
import { handleApiError } from "@/lib/errors";
import { requireAdmin } from "@/lib/auth";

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
// ADMIN ONLY (enforced below) — this confirms money was received.
export async function PATCH(request: NextRequest, { params }: RouteParams) {
  try {
    // ADMIN ONLY. This asserts money was received.
    await requireAdmin(request);

    const { id } = orderIdParamSchema.parse(await params);
    const order = await paymentService.verify(id);
    return successResponse(order);
  } catch (error) {
    return handleApiError(error);
  }
}
