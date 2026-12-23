import type { RequestHandler } from 'express';
import type { ZodType } from 'zod';

export interface RequestValidationSchemas {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
}

/**
 * Validates and sanitises the selected parts of an incoming request against Zod
 * schemas. Parsed values replace the originals so controllers receive typed,
 * stripped data. ZodError instances are forwarded to the error handler.
 *
 * Usage: router.post('/', validate({ body: createItemSchema }), controller)
 */
export const validate = (schemas: RequestValidationSchemas): RequestHandler => {
  return (req, _res, next) => {
    try {
      const targets = ['params', 'query', 'body'] as const;

      for (const target of targets) {
        const schema = schemas[target];
        if (!schema) {
          continue;
        }

        const parsed: unknown = schema.parse(req[target]);

        Object.defineProperty(req, target, {
          value: parsed,
          writable: true,
          configurable: true,
          enumerable: true,
        });
      }

      next();
    } catch (error) {
      next(error);
    }
  };
};

export default validate;
