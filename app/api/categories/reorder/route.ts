import { NextRequest } from "next/server";
import { categoryService } from "@/services/category.service";
import { successResponse } from "@/lib/api-response";
import { handleApiError } from "@/lib/errors";
import { requireAdmin } from "@/lib/auth";
import { reorderCategoriesSchema } from "@/validations/category.validation";

// PATCH /api/categories/reorder
// Body: { items: [{ id: string (uuid), displayOrder: number }, ...] }
export async function PATCH(request: NextRequest) {
  try {
    // ADMIN ONLY.
    await requireAdmin(request);

    const body = await request.json();
    const input = reorderCategoriesSchema.parse(body);

    const categories = await categoryService.reorderCategories(input);
    return successResponse(categories);
  } catch (error) {
    return handleApiError(error);
  }
}