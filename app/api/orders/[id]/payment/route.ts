import { NextRequest } from "next/server";
import { paymentService } from "@/services/payment.service";
import { orderIdParamSchema } from "@/validations/order.validation";
import { successResponse } from "@/lib/api-response";
import { handleApiError } from "@/lib/errors";
import { consumeRateLimit } from "@/lib/rate-limit";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// GET /api/orders/[id]/payment
//
// CUSTOMER read, PUBLIC and unauthenticated by design (no customer
// accounts): the state behind the GCash screen — where the payment stands,
// the reference the customer submitted, and why it was rejected if it was.
//
// The UUID is the authorization. Order numbers are sequential and so the
// tracking endpoint keys on them and serves a smaller shape; a v4 UUID
// cannot be walked, so holding this link is the permission, the same way a
// password-reset link works. The service returns an allow-listed shape
// with no customer PII in it regardless.
//
// Rate-limited under the trackOrder bucket: it is a read, and the same
// polling shape as tracking.
export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    await consumeRateLimit(request, "trackOrder");

    const { id } = orderIdParamSchema.parse(await params);
    const state = await paymentService.getPublicPaymentState(id);
    return successResponse(state);
  } catch (error) {
    return handleApiError(error);
  }
}
