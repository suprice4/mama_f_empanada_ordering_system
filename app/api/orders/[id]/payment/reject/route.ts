import { NextRequest } from "next/server";
import { paymentService } from "@/services/payment.service";
import { orderIdParamSchema } from "@/validations/order.validation";
import { successResponse } from "@/lib/api-response";
import { handleApiError } from "@/lib/errors";
import { requireAdmin } from "@/lib/auth";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// PATCH /api/orders/[id]/payment/reject
//
// ADMIN action: the reference does not match anything she received.
//
// Sends the order back to PENDING so the customer can resubmit — a
// mistyped reference is far more common than a fraudulent one. An order
// that genuinely must die is cancelled explicitly via
// PATCH /api/orders/[id]/status instead.
//
// Optional body: { "rejectionReason": "..." }. Supplying one is strongly
// encouraged; without it the customer has nothing to act on and will
// resubmit the same wrong number.
//
// ADMIN ONLY (enforced below).
export async function PATCH(request: NextRequest, { params }: RouteParams) {
  try {
    // ADMIN ONLY.
    await requireAdmin(request);

    const { id } = orderIdParamSchema.parse(await params);

    // Body is optional here, unlike every other write route: rejecting
    // without a reason is allowed. An empty or absent body must not become
    // a 400 "Invalid JSON", so parse defensively.
    const body = await request.json().catch(() => ({}));

    const order = await paymentService.reject(id, body);
    return successResponse(order);
  } catch (error) {
    return handleApiError(error);
  }
}
