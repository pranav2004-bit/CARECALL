import { badRequest, formatZodError } from './errors.js';

/** Validates req[source] against a zod schema and replaces it with the parsed value. */
export function validate(schema, source = 'body') {
  return (req, res, next) => {
    const result = schema.safeParse(req[source] ?? {});
    if (!result.success) {
      return next(badRequest('Please check the highlighted fields', formatZodError(result.error)));
    }
    if (source === 'query') {
      // req.query is a getter in Express 5; stash the parsed copy separately.
      req.validQuery = result.data;
    } else {
      req[source] = result.data;
    }
    next();
  };
}
