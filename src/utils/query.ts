import { AppError } from './AppError.js';

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

/** Escapes user input before embedding it in a RegExp for search filters. */
export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Parses a comma-separated sort expression such as `-createdAt` or
 * `requestStatus,-preferredDate` into a Mongoose sort object, rejecting any
 * field that is not explicitly allowed.
 */
export function parseSort(
  sortParam: string | undefined,
  allowedFields: readonly string[],
  defaultSort = '-createdAt',
): Record<string, 1 | -1> {
  const raw = (sortParam ?? '').trim() || defaultSort;
  const sort: Record<string, 1 | -1> = {};

  for (const token of raw.split(',')) {
    const value = token.trim();
    if (!value) {
      continue;
    }

    const descending = value.startsWith('-');
    const field = descending ? value.slice(1) : value;

    if (!allowedFields.includes(field)) {
      throw new AppError(
        `Invalid sort field "${field}". Allowed fields: ${allowedFields.join(', ')}.`,
        400,
      );
    }

    sort[field] = descending ? -1 : 1;
  }

  return sort;
}

export function buildPaginationMeta(total: number, page: number, limit: number): PaginationMeta {
  const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

  return {
    page,
    limit,
    total,
    totalPages,
    hasNextPage: page < totalPages,
    hasPrevPage: page > 1 && totalPages > 0,
  };
}
