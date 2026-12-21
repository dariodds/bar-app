import { z } from 'zod';

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

/** Validate input with Zod; invalid input becomes a 400 response. */
export function parse<T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) throw new HttpError(400, 'Invalid request', r.error.issues);
  return r.data;
}

export const uuid = z.string().uuid();
export const isoDate = z.string().datetime({ offset: true });
export const id = z.coerce.number().int().positive();
export const workstation = z.string().min(1).max(20);
