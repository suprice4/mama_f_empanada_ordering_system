import { NextRequest } from "next/server";
import { categoryService } from "@/services/category.service";
import { successResponse } from "@/lib/api-response";
import { handleApiError } from "@/lib/errors";
import { requireAdmin } from "@/lib/auth";
import { paginationQuerySchema } from "@/lib/pagination";
import { categoryQuerySchema, createCategorySchema } from "@/validations/category.validation";

// GET /api/categories?includeArchived=true&page=1&limit=20
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);

    const query = categoryQuerySchema.parse({
      includeArchived: searchParams.get("includeArchived") ?? undefined,
    });

    const pagination = paginationQuerySchema.parse({
      page: searchParams.get("page") ?? undefined,
      limit: searchParams.get("limit") ?? undefined,
    });

    // Archived categories are the admin view.
    if (query.includeArchived) {
      await requireAdmin(request);
    }

    const categories = await categoryService.getAllCategories({
      page: pagination.page,
      limit: pagination.limit,
      includeArchived: query.includeArchived,
    });

    return successResponse(categories);
  } catch (error) {
    return handleApiError(error);
  }
}

// POST /api/categories
export async function POST(request: NextRequest) {
  try {
    // ADMIN ONLY. Creating a category is a catalog write.
    await requireAdmin(request);

    const body = await request.json();
    const input = createCategorySchema.parse(body);

    const category = await categoryService.createCategory(input);
    return successResponse(category, 201);
  } catch (error) {
    return handleApiError(error);
  }
}