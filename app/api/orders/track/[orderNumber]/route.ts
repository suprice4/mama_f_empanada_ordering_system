import { z } from "zod";
import { orderService } from "@/services/order.service";
import { successResponse } from "@/lib/api-response";
import { handleApiError } from "@/lib/errors";

const orderNumberParamSchema = z.object({
  orderNumber: z.string().min(1),
});

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ orderNumber: string }> }
) {
  try {
    const { orderNumber } = orderNumberParamSchema.parse(await params);
    const order = await orderService.getOrderByOrderNumber(orderNumber);
    return successResponse(order);
  } catch (error) {
    return handleApiError(error);
  }
}