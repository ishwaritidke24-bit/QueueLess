function validateRequestPart(schema, part) {
  return (req, _res, next) => {
    const result = schema.safeParse(req[part]);

    if (!result.success) {
      const error = new Error('Validation failed');
      error.statusCode = 400;
      error.details = result.error.issues.map((issue) => ({
        field:
          part === 'body'
            ? issue.path.join('.')
            : [part, ...issue.path].join('.'),
        message: issue.message,
      }));
      return next(error);
    }

    if (part === 'query') {
      req.validatedQuery = result.data;
    } else {
      req[part] = result.data;
    }
    return next();
  };
}

/**
 * Creates an Express middleware that validates a request part against a Zod schema.
 */
export const validateBody = (schema) => validateRequestPart(schema, 'body');
export const validateParams = (schema) => validateRequestPart(schema, 'params');
export const validateQuery = (schema) => validateRequestPart(schema, 'query');
