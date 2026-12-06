import { orderService } from "@/services/order.service";
import { orderIdParamSchema } from "@/validations/order.validation";
import { successResponse } from "@/lib/api-response";
import { handleApiError } from "@/lib/errors";
import { requireAdmin } from "@/lib/auth";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    // ADMIN ONLY. The full order, including customer PII.
    await requireAdmin(request);

    const { id } = orderIdParamSchema.parse(await params);
    const order = await orderService.getOrderById(id);
    return successResponse(order);
  } catch (error) {
    return handleApiError(error);
  }
}