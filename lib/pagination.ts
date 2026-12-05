import { z } from "zod";

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

export const DEFAULT_PAGE = 1;
export const DEFAULT_LIMIT = 20;

/**
 * Normalizes pagination input into everything a service needs:
 * `skip`/`take` for the Prisma query, and the resolved `page`/`limit`
 * for the response envelope. Callers may omit either value (e.g. an
 * optional `?page=` query param), so defaults are applied here instead
 * of being repeated in every service.
 */
export function getPaginationParams(input: { page?: number; limit?: number }): {
  skip: number;
  take: number;
  page: number;
  limit: number;
} {
  const page = input.page ?? DEFAULT_PAGE;
  const limit = input.limit ?? DEFAULT_LIMIT;

  return {
    skip: (page - 1) * limit,
    take: limit,
    page,
    limit,
  };
}

export interface PaginatedResponse<T> {
  data: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export function buildPaginatedResponse<T>(
  data: T[],
  total: number,
  page: number,
  limit: number,
): PaginatedResponse<T> {
  return {
    data,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}