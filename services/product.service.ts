import { productRepository } from "@/repositories/product.repository";
import { categoryRepository } from "@/repositories/category.repository";
import { slugify } from "@/lib/slug";
import { NotFoundError, ConflictError, ValidationError } from "@/lib/errors";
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

export type MenuSection = {
  category: { name: string; slug: string };
  products: {
    id: string;
    slug: string;
    name: string;
    description: string | null;
    price: number;
    imageUrl: string | null;
  }[];
};

export const productService = {
  /**
   * The menu, grouped by category, for the customer-facing page.
   *
   * The repository already filters to available, non-archived products in
   * non-archived categories, and orders by category then product display
   * order. This adds the two things that are the service's job: Decimal
   * prices become plain numbers at the response boundary, and the flat
   * list becomes sections.
   *
   * Grouping lives here rather than in the page because a Server Component
   * and a Route Handler are peers — both call this, and neither should own
   * a rule the other needs. It is not in the repository either, which
   * returns raw Prisma rows by convention.
   *
   * Relies on the repository's ordering: rows for one category arrive
   * together, so a single pass is enough and no sort is repeated here.
   */
  async getMenu(): Promise<MenuSection[]> {
    const rows = await productRepository.findMenuProducts();

    const sections: MenuSection[] = [];
    for (const row of rows) {
      const { category, ...product } = row;
      let section = sections.at(-1);
      if (!section || section.category.slug !== category.slug) {
        section = { category, products: [] };
        sections.push(section);
      }
      section.products.push({ ...product, price: toNumber(product.price) });
    }
    return sections;
  },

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

  /**
   * The owner's menu: every live product with its availability, for the
   * Telegram toggle screen.
   *
   * Deliberately not getMenu(): that one groups by category and hides
   * unavailable products, because it serves the customer. She needs the
   * flat list including the switched-off ones.
   */
  async getOwnerMenu() {
    const products = await productRepository.findOwnerMenuProducts();

    return products.map((product) => ({
      id: product.id,
      name: product.name,
      description: product.description,
      price: product.price.toNumber(),
      isAvailable: product.isAvailable,
      categoryName: product.category.name,
    }));
  },

  /**
   * Flips availability and reports both the new value and the name, so the
   * caller can say "Chicken Empanada is now sold out" without a second
   * query.
   *
   * A toggle rather than a setter because the caller is a Telegram button
   * with no idea what the current value is — see
   * encodeToggleProductCallback.
   */
  async toggleAvailability(id: string) {
    const existing = await productRepository.findById(id);

    if (!existing) {
      throw new NotFoundError("Product not found");
    }

    if (existing.isArchived) {
      // An archived product is not on the menu at all, so toggling its
      // availability would change nothing a customer can see. Refusing is
      // clearer than silently succeeding.
      throw new ValidationError(
        `"${existing.name}" is archived, so its availability cannot be changed`,
      );
    }

    const updated = await productRepository.update(id, {
      isAvailable: !existing.isAvailable,
    });

    return {
      id: updated.id,
      name: updated.name,
      isAvailable: updated.isAvailable,
    };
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