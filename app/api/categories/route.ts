import { NextRequest } from "next/server";
import { categoryService } from "@/services/category.service";
import { successResponse } from "@/lib/api-response";
import { handleApiError } from "@/lib/errors";
import { categoryQuerySchema, createCategorySchema } from "@/validations/category.validation";

// GET /api/categories?includeArchived=true
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const query = categoryQuerySchema.parse({
      includeArchived: searchParams.get("includeArchived") ?? undefined,
    });

    const categories = await categoryService.getAllCategories(query.includeArchived);
    return successResponse(categories);
  } catch (error) {
    return handleApiError(error);
  }
}

// POST /api/categories
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const input = createCategorySchema.parse(body);

    const category = await categoryService.createCategory(input);
    return successResponse(category, 201);
  } catch (error) {
    return handleApiError(error);
  }
}