import { NextRequest } from "next/server";
import { orderService } from "@/services/order.service";
import { orderQuerySchema } from "@/validations/order.validation";
import { successResponse } from "@/lib/api-response";
import { handleApiError } from "@/lib/errors";

// GET /api/orders
//
// TODO(task 5): ADMIN ONLY — this is unauthenticated right now and returns
// every order with full customer PII (name, phone, delivery address) for
// every customer. It must be behind Supabase Auth before any deploy.
// Public order tracking is GET /api/orders/track/[orderNumber], which
// serves a PII-free shape instead.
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

// POST /api/orders
//
// TODO(task 5): rate-limit. Public order creation is unauthenticated by
// design (no customer accounts), which also makes it the easiest route to
// abuse.
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const order = await orderService.createOrder(body);
    return successResponse(order, 201);
  } catch (error) {
    return handleApiError(error);
  }
}