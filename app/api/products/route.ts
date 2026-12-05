import { NextRequest } from "next/server";
import { productService } from "@/services/product.service";
import { successResponse } from "@/lib/api-response";
import { handleApiError } from "@/lib/errors";
import {
  productQuerySchema,
  createProductSchema,
  type CreateProductInput,
} from "@/validations/product.validation";

// GET /api/products?includeArchived=true&includeUnavailable=true&categoryId=...&page=1&limit=20
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);

    const query = productQuerySchema.parse({
      page: searchParams.get("page") ?? undefined,
      limit: searchParams.get("limit") ?? undefined,
      includeArchived: searchParams.get("includeArchived") ?? undefined,
      includeUnavailable: searchParams.get("includeUnavailable") ?? undefined,
      categoryId: searchParams.get("categoryId") ?? undefined,
    });

    const products = await productService.getAllProducts({
      page: query.page,
      limit: query.limit,
      includeArchived: query.includeArchived,
      includeUnavailable: query.includeUnavailable,
      categoryId: query.categoryId,
    });

    return successResponse(products);
  } catch (error) {
    return handleApiError(error);
  }
}

// POST /api/products
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    // Route-level validation for early 400 feedback (matches Category's
    // convention). We intentionally do NOT use this parsed result as the
    // service argument below: .parse() returns the POST-transform output
    // (price: number), but productService.createProduct expects
    // CreateProductInput (z.input, PRE-transform price: string) — the
    // service performs its own authoritative parse/transform internally.
    createProductSchema.parse(body);

    const product = await productService.createProduct(body as CreateProductInput);
    return successResponse(product, 201);
  } catch (error) {
    return handleApiError(error);
  }
}