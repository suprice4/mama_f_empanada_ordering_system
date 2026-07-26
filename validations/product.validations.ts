import { z } from "zod";
import { paginationQuerySchema } from "@/lib/pagination";

export const nameSchema = z.string().trim().min(2).max(100);

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2)
  .max(120)
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Slug must be lowercase alphanumeric with single hyphens"
  );

export const displayOrderSchema = z.number().int().nonnegative();

// Price arrives as a string (e.g. "12.99") and is validated to exactly
// 0-2 decimal places before being converted to a number. See explanation
// section (A) for why this is preferred over accepting a raw number.
export const priceSchema = z
  .string()
  .trim()
  .regex(
    /^\d+(\.\d{1,2})?$/,
    "Price must be a positive number with up to 2 decimal places"
  )
  .transform((val) => Number(val))
  .refine((val) => val > 0, "Price must be greater than 0");

export const createProductSchema = z.object({
  categoryId: z.string().uuid(),
  name: nameSchema,
  slug: slugSchema.optional(),
  description: z.string().trim().max(500).optional(),
  price: priceSchema,
  imageUrl: z.string().url().optional(),
  isAvailable: z.boolean().optional().default(true),
  displayOrder: displayOrderSchema.optional(),
});

export const updateProductSchema = z
  .object({
    categoryId: z.string().uuid().optional(),
    name: nameSchema.optional(),
    slug: slugSchema.optional(),
    description: z.string().trim().max(500).optional(),
    price: priceSchema.optional(),
    imageUrl: z.string().url().optional(),
    isAvailable: z.boolean().optional(),
    displayOrder: displayOrderSchema.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided",
  });

const booleanQueryTransform = z
  .enum(["true", "false"])
  .optional()
  .transform((val) => val === "true");

export const productQuerySchema = paginationQuerySchema.extend({
  includeArchived: booleanQueryTransform,
  includeUnavailable: booleanQueryTransform,
  categoryId: z.string().uuid().optional(),
});

export const productIdParamSchema = z.object({
  id: z.string().uuid(),
});

export type CreateProductInput = z.input<typeof createProductSchema>;
export type UpdateProductInput = z.input<typeof updateProductSchema>;
export type ProductQueryInput = z.input<typeof productQuerySchema>;