/**
 * Converts a display name into a URL-safe slug.
 * "Beef Empanada!" -> "beef-empanada"
 * Shared across Category/Product (and any future sluggable entity).
 */
export function slugify(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "") // strip accents
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}