import { productRepository } from "@/repositories/product.repository";
import { categoryRepository } from "@/repositories/category.repository";
import { slugify } from "@/lib/slug";
import { NotFoundError, ConflictError } from "@/lib/errors";
import { getPaginationParams, buildPaginatedResponse } from "@/lib/pagination";
import { toNumber } from "@/lib/money";
import {
  createProductSchema,
  updateProductSchema,
  type CreateProductInput,
  type UpdateProductInput,
} from "@/validations/product.validation";

type ProductFilters = {
  page?: number;
  limit?: number;
  includeArchived?: boolean;
  categoryId?: string;
  includeUnavailable?: boolean;
};

/**
 * Normalizes a raw Prisma Product (with or without an included
 * `category` relation — create()/update() don't include it,
 * findById()/findBySlug()/findAllPaginated() do) into the API response
 * shape: same fields, but `price` converted from Decimal to a plain
 * JS number.
 *
 * No round2() here — see the plain-language explanation below for why
 * that's deferred to Order's summation logic rather than applied per
 * single-Product read.
 */
function toProductResponse<T extends { price: unknown }>(
  product: T
): Omit<T, "price"> & { price: number } {
  return {
    ...product,
    price: toNumber(product.price),
  };
}

export const productService = {
  async getAllProducts(filters: ProductFilters) {
    const {
      page = 1,
      limit = 20,
      includeArchived = false,
      categoryId,
      includeUnavailable = false,
    } = filters;

    const { skip, take } = getPaginationParams({ page, limit });

    // DB-level filtering + pagination now, matching Category's precedent —
    // no more fetching every row and slicing in-memory.
    const { data, total } = await productRepository.findAllPaginated({
      skip,
      take,
      includeArchived,
      includeUnavailable,
      categoryId,
    });

    const normalizedData = data.map(toProductResponse);

    return buildPaginatedResponse(normalizedData, total, page, limit);
  },

  async getProductById(id: string) {
    const product = await productRepository.findById(id);

    if (!product || product.isArchived) {
      throw new NotFoundError("Product not found");
    }

    return toProductResponse(product);
  },

  async getProductBySlug(slug: string) {
    const product = await productRepository.findBySlug(slug);

    if (!product || product.isArchived) {
      throw new NotFoundError("Product not found");
    }

    return toProductResponse(product);
  },

  async createProduct(input: CreateProductInput) {
    const parsed = createProductSchema.parse(input);

    const category = await categoryRepository.findById(parsed.categoryId);

    if (!category || category.isArchived) {
      throw new NotFoundError("Category not found");
    }

    const slug = parsed.slug ?? slugify(parsed.name);

    if (!slug) {
      throw new ConflictError(
        "Unable to generate a valid slug from the given name"
      );
    }

    const created = await productRepository.create({
      categoryId: parsed.categoryId,
      slug,
      name: parsed.name,
      description: parsed.description,
      price: parsed.price,
      imageUrl: parsed.imageUrl,
      displayOrder: parsed.displayOrder,
    });

    return toProductResponse(created);
  },

  async updateProduct(id: string, input: UpdateProductInput) {
    const parsed = updateProductSchema.parse(input);

    const existing = await productRepository.findById(id);

    if (!existing) {
      throw new NotFoundError("Product not found");
    }

    if (parsed.categoryId) {
      const category = await categoryRepository.findById(parsed.categoryId);

      if (!category || category.isArchived) {
        throw new NotFoundError("Category not found");
      }
    }

    const slug =
      parsed.slug ?? (parsed.name ? slugify(parsed.name) : undefined);

    const updated = await productRepository.update(id, {
      categoryId: parsed.categoryId,
      name: parsed.name,
      slug,
      description: parsed.description,
      price: parsed.price,
      imageUrl: parsed.imageUrl,
      displayOrder: parsed.displayOrder,
      isAvailable: parsed.isAvailable,
    });

    return toProductResponse(updated);
  },

  async archiveProduct(id: string) {
    const existing = await productRepository.findById(id);

    if (!existing) {
      throw new NotFoundError("Product not found");
    }

    if (existing.isArchived) {
      return toProductResponse(existing);
    }

    const archived = await productRepository.update(id, { isArchived: true });

    return toProductResponse(archived);
  },

  async setAvailability(id: string, isAvailable: boolean) {
    const existing = await productRepository.findById(id);

    if (!existing) {
      throw new NotFoundError("Product not found");
    }

    const updated = await productRepository.update(id, { isAvailable });

    return toProductResponse(updated);
  },
};