import { productRepository } from "@/repositories/product.repository";
import { categoryRepository } from "@/repositories/category.repository";
import { slugify } from "@/lib/slug";
import { NotFoundError, ConflictError } from "@/lib/errors";
import { getPaginationParams, buildPaginatedResponse } from "@/lib/pagination";
import {
  createProductSchema,
  updateProductSchema,
  type CreateProductInput,
  type UpdateProductInput,
} from "@/validations/product.validations";

type ProductFilters = {
  page?: number;
  limit?: number;
  includeArchived?: boolean;
  categoryId?: string;
  includeUnavailable?: boolean;
};

export const productService = {
  async getAllProducts(filters: ProductFilters) {
    const {
      page = 1,
      limit = 20,
      includeArchived = false,
      categoryId,
      includeUnavailable = false,
    } = filters;

    // productRepository.findAll() has no where/skip/take support (unlike
    // category's findAllPaginated), so filtering + pagination happen here
    // in-memory rather than at the DB level. See flagged note above.
    const allProducts = await productRepository.findAll();

    const filtered = allProducts.filter((product) => {
      if (!includeArchived && product.isArchived) return false;
      if (!includeUnavailable && !product.isAvailable) return false;
      if (categoryId && product.categoryId !== categoryId) return false;
      return true;
    });

    const total = filtered.length;
    const { skip, take } = getPaginationParams({ page, limit });
    const data = filtered.slice(skip, skip + take);

    return buildPaginatedResponse(data, total, page, limit);
  },

  async getProductById(id: string) {
    const product = await productRepository.findById(id);

    if (!product || product.isArchived) {
      throw new NotFoundError("Product not found");
    }

    return product;
  },

  async getProductBySlug(slug: string) {
    const product = await productRepository.findBySlug(slug);

    if (!product || product.isArchived) {
      throw new NotFoundError("Product not found");
    }

    return product;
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

    return productRepository.create({
      categoryId: parsed.categoryId,
      slug,
      name: parsed.name,
      description: parsed.description,
      price: parsed.price,
      imageUrl: parsed.imageUrl,
      displayOrder: parsed.displayOrder,
    });
  },

  async updateProduct(id: string, input: UpdateProductInput) {
    const parsed = updateProductSchema.parse(input);

    const existing = await productRepository.findById(id);

    if (!existing) {
      throw new NotFoundError("Product not found");
    }

    // Same precedent as Category: archived products CAN be updated here.
    // getProductById/getProductBySlug still 404 on archived (customer-facing
    // lookups), but staff need to edit an archived product's details without
    // unarchiving it first. See explanation section (A) for reasoning.
    if (parsed.categoryId) {
      const category = await categoryRepository.findById(parsed.categoryId);

      if (!category || category.isArchived) {
        throw new NotFoundError("Category not found");
      }
    }

    // Slug regenerated from new name only if slug not explicitly given,
    // same convention as updateCategory.
    const slug =
      parsed.slug ?? (parsed.name ? slugify(parsed.name) : undefined);

    return productRepository.update(id, {
      categoryId: parsed.categoryId,
      name: parsed.name,
      slug,
      description: parsed.description,
      price: parsed.price,
      imageUrl: parsed.imageUrl,
      displayOrder: parsed.displayOrder,
      isAvailable: parsed.isAvailable,
    });
  },

  async archiveProduct(id: string) {
    const existing = await productRepository.findById(id);

    if (!existing) {
      throw new NotFoundError("Product not found");
    }

    if (existing.isArchived) {
      return existing;
    }

    return productRepository.update(id, { isArchived: true });
  },

  async setAvailability(id: string, isAvailable: boolean) {
    const existing = await productRepository.findById(id);

    if (!existing) {
      throw new NotFoundError("Product not found");
    }

    return productRepository.update(id, { isAvailable });
  },
};