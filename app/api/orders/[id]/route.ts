import { orderService } from "@/services/order.service";
import { orderIdParamSchema } from "@/validations/order.validation";
import { successResponse } from "@/lib/api-response";
import { handleApiError } from "@/lib/errors";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = orderIdParamSchema.parse(await params);
    const order = await orderService.getOrderById(id);
    return successResponse(order);
  } catch (error) {
    return handleApiError(error);
  }
}