import { NextRequest } from "next/server";
import { categoryService } from "@/services/category.service";
import { successResponse } from "@/lib/api-response";
import { handleApiError } from "@/lib/errors";
import { requireAdmin } from "@/lib/auth";
import { categoryIdParamSchema, updateCategorySchema } from "@/validations/category.validation";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// GET /api/categories/[id]
export async function GET(_request: NextRequest, { params }: RouteParams) {
  try {
    const { id } = categoryIdParamSchema.parse(await params);
    const category = await categoryService.getCategoryById(id);
    return successResponse(category);
  } catch (error) {
    return handleApiError(error);
  }
}

// PATCH /api/categories/[id]
export async function PATCH(request: NextRequest, { params }: RouteParams) {
  try {
    // ADMIN ONLY.
    await requireAdmin(request);

    const { id } = categoryIdParamSchema.parse(await params);
    const body = await request.json();
    const input = updateCategorySchema.parse(body);

    const category = await categoryService.updateCategory(id, input);
    return successResponse(category);
  } catch (error) {
    return handleApiError(error);
  }
}

// DELETE /api/categories/[id]  (soft delete / archive, not a hard delete)
export async function DELETE(request: NextRequest, { params }: RouteParams) {
  try {
    // ADMIN ONLY.
    await requireAdmin(request);

    const { id } = categoryIdParamSchema.parse(await params);
    const category = await categoryService.archiveCategory(id);
    return successResponse(category);
  } catch (error) {
    return handleApiError(error);
  }
}