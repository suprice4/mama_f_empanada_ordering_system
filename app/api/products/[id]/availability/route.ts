import { NextRequest } from "next/server";
import { z } from "zod";
import { productService } from "@/services/product.service";
import { successResponse } from "@/lib/api-response";
import { handleApiError } from "@/lib/errors";
import { requireAdmin } from "@/lib/auth";
import { productIdParamSchema } from "@/validations/product.validation";

interface RouteParams {
  params: Promise<{ id: string }>;
}

const setAvailabilitySchema = z.object({
  isAvailable: z.boolean(),
});

// PATCH /api/products/[id]/availability
export async function PATCH(request: NextRequest, { params }: RouteParams) {
  try {
    // ADMIN ONLY.
    await requireAdmin(request);

    const { id } = productIdParamSchema.parse(await params);
    const body = await request.json();
    const { isAvailable } = setAvailabilitySchema.parse(body);

    const product = await productService.setAvailability(id, isAvailable);
    return successResponse(product);
  } catch (error) {
    return handleApiError(error);
  }
}