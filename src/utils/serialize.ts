function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

/**
 * Adds a string `id` alias next to `_id` on plain (lean) Mongoose objects and
 * recurses into nested objects/arrays such as populated references.
 *
 * Mutates the given object (expected to be a fresh lean/toObject result).
 */
export function addIdFields<T>(value: T): T {
  if (Array.isArray(value)) {
    for (const item of value as unknown[]) {
      addIdFields(item);
    }
    return value;
  }

  if (!isPlainObject(value)) {
    return value;
  }

  const record = value as Record<string, unknown>;

  if (record._id !== undefined && record._id !== null && record.id === undefined) {
    record.id = String(record._id);
  }

  for (const key of Object.keys(record)) {
    const nested = record[key];
    if (Array.isArray(nested) || isPlainObject(nested)) {
      addIdFields(nested);
    }
  }

  return value;
}

/** Checks whether a plain object has at least one property set to a defined value. */
export function hasDefinedFields(value: Record<string, unknown>): boolean {
  return Object.values(value).some((field) => field !== undefined);
}
