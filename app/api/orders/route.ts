import { NextRequest } from "next/server";
import { orderService } from "@/services/order.service";
import { orderQuerySchema } from "@/validations/order.validation";
import { successResponse } from "@/lib/api-response";
import { handleApiError } from "@/lib/errors";

export async function GET(request: NextRequest) {
  try {
    const searchParams = Object.fromEntries(request.nextUrl.searchParams);
    const query = orderQuerySchema.parse(searchParams);
    const result = await orderService.getAllOrders(query);
    return successResponse(result);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const order = await orderService.createOrder(body);
    return successResponse(order, 201);
  } catch (error) {
    return handleApiError(error);
  }
}