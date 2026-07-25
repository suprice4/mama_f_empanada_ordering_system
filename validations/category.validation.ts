import { z } from "zod";

// --- Shared field-level schemas ---------------------------------------

const nameSchema = z
  .string()
  .trim()
  .min(2, "Name must be at least 2 characters")
  .max(100, "Name must be at most 100 characters");

const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, "Slug must be at least 2 characters")
  .max(120, "Slug must be at most 120 characters")
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Slug must be lowercase letters, numbers, and hyphens only",
  );

const displayOrderSchema = z
  .number({ error: "displayOrder must be a number" })
  .int("displayOrder must be an integer")
  .nonnegative("displayOrder cannot be negative");

// --- Request body schemas -----------------------------------------------

/**
 * POST /api/categories
 * slug is optional — the service auto-generates it from `name` if omitted.
 */
export const createCategorySchema = z.object({
  name: nameSchema,
  slug: slugSchema.optional(),
  displayOrder: displayOrderSchema.optional(),
});

/**
 * PATCH /api/categories/[id]
 * Partial — but at least one field must be provided.
 */
export const updateCategorySchema = z
  .object({
    name: nameSchema,
    slug: slugSchema,
    displayOrder: displayOrderSchema,
    isArchived: z.boolean(),
  })
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided",
  });

/**
 * Drag-and-drop reorder payload.
 * NOTE: category.repository.ts has no batch-update method yet — see
 * reorderCategories() in category.service.ts for the current fallback
 * and the recommended repository addition.
 */
export const reorderCategoriesSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().uuid("id must be a valid UUID"),
        displayOrder: displayOrderSchema,
      }),
    )
    .min(1, "At least one item is required"),
});

// --- Query / param schemas -----------------------------------------------

/**
 * GET /api/categories?includeArchived=true
 * Query params always arrive as strings, so we coerce "true"/"false" -> boolean.
 */
export const categoryQuerySchema = z.object({
  includeArchived: z
    .union([z.literal("true"), z.literal("false"), z.undefined()])
    .optional()
    .transform((value) => value === "true"),
});

export const categoryIdParamSchema = z.object({
  id: z.string().uuid("id must be a valid UUID"),
});

// --- Inferred types --------------------------------------------------------

export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
export type ReorderCategoriesInput = z.infer<typeof reorderCategoriesSchema>;
export type CategoryQueryInput = z.infer<typeof categoryQuerySchema>;