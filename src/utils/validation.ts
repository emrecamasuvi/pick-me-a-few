import { HttpError } from '../middleware/errors.ts';

// YouTube IDs are URL-safe base64. The lengths are generous so new ID shapes keep
// working, while anything that could alter an upstream request is rejected.
const VIDEO_ID = /^[\w-]{6,32}$/;

export const isVideoId = (value: unknown): value is string => typeof value === 'string' && VIDEO_ID.test(value);

/** The fields of a JSON request body. No body at all counts as no fields; anything but an object is a 400. */
export function bodyFields(body: unknown): Record<string, unknown> {
  if (body === undefined || body === null) return {};
  if (typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'The request body must be a JSON object');
  }
  return body as Record<string, unknown>;
}

/** An array of at most `max` IDs, or a 400. */
export function parseIdList<T extends string>(
  value: unknown,
  isId: (item: unknown) => item is T,
  { field, max }: { field: string; max: number },
): T[] {
  if (!Array.isArray(value) || value.length > max || !value.every(isId)) {
    throw new HttpError(400, `${field} must be an array of at most ${max} valid IDs`);
  }
  return value;
}

/** A trimmed string of at most `max` characters, the fallback when absent, or a 400. */
export function parseText(value: unknown, { field, max, fallback }: { field: string; max: number; fallback: string }) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value !== 'string' || value.length > max) {
    throw new HttpError(400, `${field} must be a string of at most ${max} characters`);
  }
  return value.trim() || fallback;
}
