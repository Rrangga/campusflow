import type { z } from 'zod';
import { validationError, type FieldErrors } from './errors.js';

export function zodFieldErrors(error: z.ZodError): FieldErrors {
  const fields: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path.length ? issue.path.join('.') : '_';
    fields[key] ??= issue.message;
  }
  return fields;
}

/** Validasi data dengan schema zod; melempar AppError 400 dengan `fields` per kolom. */
export function parseOrThrow<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  const result = schema.safeParse(data ?? {});
  if (!result.success) throw validationError(zodFieldErrors(result.error));
  return result.data;
}
