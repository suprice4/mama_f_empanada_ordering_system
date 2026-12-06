import { NextRequest, after } from "next/server";
import { orderService } from "@/services/order.service";
import { orderQuerySchema } from "@/validations/order.validation";
import { successResponse } from "@/lib/api-response";
import { handleApiError } from "@/lib/errors";
import { requireAdmin } from "@/lib/auth";
import { consumeRateLimit } from "@/lib/rate-limit";
import { notificationService } from "@/services/notification.service";

// GET /api/orders
//
// ADMIN ONLY (enforced below): returns every order with full customer PII
// — name, phone, delivery address — for every customer.
// Public order tracking is GET /api/orders/track/[orderNumber], which
// serves a PII-free shape instead.
export async function GET(request: NextRequest) {
  try {
    // ADMIN ONLY. Returns every customer's name, phone and address.
    await requireAdmin(request);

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
// PUBLIC and unauthenticated by design — there are no customer accounts.
// Rate-limited per client because it is the easiest route to abuse: each
// call writes several rows and books time-slot capacity.
export async function POST(request: NextRequest) {
  try {
    await consumeRateLimit(request, "createOrder");

    const body = await request.json();
    const order = await orderService.createOrder(body);

    // Notify the shop owner AFTER the response is sent.
    //
    // after() is what makes "a notification failure must never fail the
    // order" true rather than merely intended: the order is already
    // committed and the customer already has their 201, so nothing that
    // happens in here can change the outcome. It also keeps a slow
    // Telegram call out of the customer's wait.
    //
    // Deliberately NOT inside orderService.createOrder: the verification
    // scripts call that service directly, and placing it there would make
    // every test run send real messages.
    after(async () => {
      const result = await notificationService.notifyNewOrder(order.id);
      if (!result.ok) {
        console.error(
          `Telegram notification failed for ${order.orderNumber}: ${result.error}`,
        );
      }
    });

    return successResponse(order, 201);
  } catch (error) {
    return handleApiError(error);
  }
}