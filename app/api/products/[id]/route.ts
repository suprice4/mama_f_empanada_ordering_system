import { NextRequest } from "next/server";
import { productService } from "@/services/product.service";
import { successResponse } from "@/lib/api-response";
import { handleApiError } from "@/lib/errors";
import { requireAdmin } from "@/lib/auth";
import {
  productIdParamSchema,
  updateProductSchema,
  type UpdateProductInput,
} from "@/validations/product.validation";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// GET /api/products/[id]
export async function GET(_request: NextRequest, { params }: RouteParams) {
  try {
    const { id } = productIdParamSchema.parse(await params);
    const product = await productService.getProductById(id);
    return successResponse(product);
  } catch (error) {
    return handleApiError(error);
  }
}

// PATCH /api/products/[id]
export async function PATCH(request: NextRequest, { params }: RouteParams) {
  try {
    // ADMIN ONLY.
    await requireAdmin(request);

    const { id } = productIdParamSchema.parse(await params);
    const body = await request.json();

    // Same reasoning as POST /api/products: validate here for early 400s,
    // but pass the raw pre-transform body (not the parsed output) to the
    // service, since UpdateProductInput is z.input (price: string) and the
    // service does its own authoritative parse internally.
    updateProductSchema.parse(body);

    const product = await productService.updateProduct(id, body as UpdateProductInput);
    return successResponse(product);
  } catch (error) {
    return handleApiError(error);
  }
}

// DELETE /api/products/[id]  (soft delete / archive, not a hard delete)
export async function DELETE(request: NextRequest, { params }: RouteParams) {
  try {
    // ADMIN ONLY.
    await requireAdmin(request);

    const { id } = productIdParamSchema.parse(await params);
    const product = await productService.archiveProduct(id);
    return successResponse(product);
  } catch (error) {
    return handleApiError(error);
  }
}