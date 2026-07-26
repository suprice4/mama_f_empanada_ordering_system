import { categoryRepository } from "@/repositories/category.repository";
import { NotFoundError, ConflictError } from "../lib/errors";
import { slugify } from "../lib/slug";
import {
  paginationQuerySchema,
  getPaginationParams,
  buildPaginatedResponse,
} from "@/lib/pagination";
import {
  createCategorySchema,
  updateCategorySchema,
  reorderCategoriesSchema,
  type CreateCategoryInput,
  type UpdateCategoryInput,
  type ReorderCategoriesInput,
} from "@/validations/category.validation";

export const categoryService = {
  /**
   * Excludes archived categories by default. Pass includeArchived: true
   * for admin views that need to see everything.
   *
   * Now backed by real database-level pagination (Prisma skip/take + count()),
   * instead of loading the full table and slicing it in JS.
   */
  async getAllCategories(input: {
    page?: number;
    limit?: number;
    includeArchived?: boolean;
  }) {
    const { page, limit } = paginationQuerySchema.parse({
      page: input.page,
      limit: input.limit,
    });
    const { skip, take } = getPaginationParams({ page, limit });

    const { data, total } = await categoryRepository.findAllPaginated({
      skip,
      take,
      includeArchived: input.includeArchived ?? false,
    });

    return buildPaginatedResponse(data, total, page, limit);
  },

  /**
   * Throws NotFoundError if the category doesn't exist OR is archived —
   * archived categories are treated as "gone" from the public API surface.
   */
  async getCategoryById(id: string) {
    const category = await categoryRepository.findById(id);

    if (!category || category.isArchived) {
      throw new NotFoundError(`Category with id "${id}" not found`);
    }

    return category;
  },

  async createCategory(input: CreateCategoryInput) {
    const parsed = createCategorySchema.parse(input);
    const slug = parsed.slug ?? slugify(parsed.name);

    if (!slug) {
      throw new ConflictError(
        "Could not generate a valid slug from the provided name — please supply one explicitly",
      );
    }

    // name and slug are both @unique in the schema; a collision surfaces as
    // Prisma P2002, which lib/errors.ts -> handleApiError() turns into a 409.
    return categoryRepository.create({
      name: parsed.name,
      slug,
      displayOrder: parsed.displayOrder,
    });
  },

  async updateCategory(id: string, input: UpdateCategoryInput) {
    const parsed = updateCategorySchema.parse(input);

    const existing = await categoryRepository.findById(id);
    if (!existing) {
      throw new NotFoundError(`Category with id "${id}" not found`);
    }

    // Regenerate slug from a new name unless the caller explicitly set one.
    const slug = parsed.name && !parsed.slug ? slugify(parsed.name) : parsed.slug;

    return categoryRepository.update(id, {
      ...parsed,
      ...(slug ? { slug } : {}),
    });
  },

  /**
   * Soft delete — sets isArchived: true. Never hard-deletes.
   * Idempotent: archiving an already-archived category is a no-op.
   */
  async archiveCategory(id: string) {
    const existing = await categoryRepository.findById(id);
    if (!existing) {
      throw new NotFoundError(`Category with id "${id}" not found`);
    }

    if (existing.isArchived) {
      return existing;
    }

    return categoryRepository.update(id, { isArchived: true });
  },

  /**
   * Drag-and-drop reorder.
   *
   * ⚠️ FLAG: category.repository.ts does not currently expose a batch-update
   * method. This falls back to N sequential repository.update() calls, which
   * is NOT atomic — if the 3rd of 5 updates fails, the first two are already
   * committed and the list is left in a partially-reordered state.
   *
   * Recommended fix — add to repositories/category.repository.ts:
   *
   *   async updateDisplayOrders(items: { id: string; displayOrder: number }[]) {
   *     return prisma.$transaction(
   *       items.map((item) =>
   *         prisma.category.update({
   *           where: { id: item.id },
   *           data: { displayOrder: item.displayOrder },
   *         }),
   *       ),
   *     );
   *   }
   *
   * Then swap the Promise.all below for a single categoryRepository.updateDisplayOrders(items) call.
   */
  async reorderCategories(input: ReorderCategoriesInput) {
    const { items } = reorderCategoriesSchema.parse(input);

    const existing = await Promise.all(
      items.map((item) => categoryRepository.findById(item.id)),
    );

    existing.forEach((category, index) => {
      if (!category) {
        throw new NotFoundError(`Category with id "${items[index].id}" not found`);
      }
    });

    return Promise.all(
      items.map((item) =>
        categoryRepository.update(item.id, { displayOrder: item.displayOrder }),
      ),
    );
  },
};