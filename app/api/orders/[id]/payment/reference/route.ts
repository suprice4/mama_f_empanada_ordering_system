import { NextRequest } from "next/server";
import { paymentService } from "@/services/payment.service";
import { orderIdParamSchema } from "@/validations/order.validation";
import { successResponse } from "@/lib/api-response";
import { handleApiError } from "@/lib/errors";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// POST /api/orders/[id]/payment/reference
//
// CUSTOMER action: submit (or resubmit after a rejection) the GCash
// reference number, optionally with a screenshot URL. Moves the order to
// AWAITING_PAYMENT_VERIFICATION.
//
// Allowed from PENDING only, so a customer cannot swap the number out
// while the owner is reviewing it. A reference already claimed by another
// order is a 409.
//
// TODO(task 5): rate-limit. This is customer-facing and unauthenticated by
// design (no customer accounts), and it writes a row per call.
export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    const { id } = orderIdParamSchema.parse(await params);
    const body = await request.json();

    const order = await paymentService.submitReference(id, body);
    return successResponse(order);
  } catch (error) {
    return handleApiError(error);
  }
}
