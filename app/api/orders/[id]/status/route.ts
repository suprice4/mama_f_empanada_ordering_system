import { NextRequest } from "next/server";
import { orderService } from "@/services/order.service";
import { orderIdParamSchema } from "@/validations/order.validation";
import { successResponse } from "@/lib/api-response";
import { handleApiError } from "@/lib/errors";
import { requireAdmin } from "@/lib/auth";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// GET /api/orders/[id]/status
//
// The statuses this order may legally move to right now. Task 4's Telegram
// buttons are built from this, so the bot cannot offer a move that the
// PATCH below would reject.
//
// ADMIN ONLY (enforced below).
export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    // ADMIN ONLY.
    await requireAdmin(request);

    const { id } = orderIdParamSchema.parse(await params);
    const result = await orderService.getAllowedNextStatuses(id);
    return successResponse(result);
  } catch (error) {
    return handleApiError(error);
  }
}

// PATCH /api/orders/[id]/status
//
// Admin status change. Legality is decided by lib/order-status.ts, which
// needs the order's current status, orderType and paymentMethod — so an
// illegal move is a 400 with the reason spelled out.
//
// Payment-driven moves do NOT go through here: verifying or rejecting a
// GCash reference uses the /payment routes, which update the payment and
// the order together in one transaction.
//
// ADMIN ONLY (enforced below).
export async function PATCH(request: NextRequest, { params }: RouteParams) {
  try {
    // ADMIN ONLY.
    await requireAdmin(request);

    const { id } = orderIdParamSchema.parse(await params);
    const body = await request.json();

    const order = await orderService.updateOrderStatus(id, body);
    return successResponse(order);
  } catch (error) {
    return handleApiError(error);
  }
}
