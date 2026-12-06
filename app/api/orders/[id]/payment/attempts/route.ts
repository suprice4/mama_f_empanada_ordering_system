import { NextRequest } from "next/server";
import { paymentService } from "@/services/payment.service";
import { orderIdParamSchema } from "@/validations/order.validation";
import { successResponse } from "@/lib/api-response";
import { handleApiError } from "@/lib/errors";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// GET /api/orders/[id]/payment/attempts
//
// The full submission history for one order: every reference the customer
// tried, when, and how each was reviewed.
//
// This exists because Payment holds only the CURRENT claim — a resubmission
// overwrites the rejected reference, and a rejection clears it outright.
// PaymentAttempt is the audit trail a payment dispute actually turns on.
//
// TODO(task 5): ADMIN ONLY. It carries no customer PII, but it is
// operational data and should not be public.
export async function GET(_request: NextRequest, { params }: RouteParams) {
  try {
    const { id } = orderIdParamSchema.parse(await params);
    const history = await paymentService.getAttemptHistory(id);
    return successResponse(history);
  } catch (error) {
    return handleApiError(error);
  }
}
