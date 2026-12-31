/**
 * API configuration for the frontend
 * This centralizes all API URL handling and the one way requests are made
 */

// In development the backend runs on its own port; a production build is
// expected to be served from the same origin as the API unless told otherwise.
const baseUrl = (
  import.meta.env.VITE_API_URL || (import.meta.env.DEV ? 'http://localhost:5001' : window.location.origin)
).replace(/\/+$/, '');

export const API = {
  baseUrl,
  auth: {
    google: () => `${baseUrl}/api/auth/google`,
    logout: () => `${baseUrl}/api/auth/logout`,
    profile: () => `${baseUrl}/api/auth/profile`,
    playlists: () => `${baseUrl}/api/auth/playlists`,
  },
  playlist: {
    getById: (id: string) => `${baseUrl}/api/playlist/${encodeURIComponent(id)}`,
    blend: () => `${baseUrl}/api/playlists/blend`,
    create: () => `${baseUrl}/api/playlists/create`,
  },
};

/** A request the API answered with an error. `status` is 0 when it never answered. */
export class ApiError extends Error {
  readonly status: number;
  /** The parsed error response, for the few errors that carry more than a message. */
  readonly body: unknown;

  constructor(message: string, status: number, body: unknown = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

const isAbort = (error: unknown) => error instanceof DOMException && error.name === 'AbortError';

const errorMessage = (data: unknown): string | undefined => {
  if (typeof data !== 'object' || data === null || !('error' in data)) return undefined;
  return typeof data.error === 'string' ? data.error : undefined;
};

/**
 * Calls the API with the session cookie and resolves with its JSON body.
 * Every failure rejects with an `ApiError` carrying a message fit to show the
 * user. An aborted request rejects with the browser's own `AbortError`.
 */
export async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { credentials: 'include', ...init });
  } catch (error) {
    if (isAbort(error)) throw error;
    throw new ApiError('Could not reach the server. Please try again.', 0);
  }

  const data: unknown = await response.json().catch((error: unknown) => {
    if (isAbort(error)) throw error;
    return null;
  });
  if (!response.ok || data === null) {
    throw new ApiError(errorMessage(data) ?? `Request failed (${response.status})`, response.status, data);
  }
  return data as T;
}

export function postJson<T>(url: string, body: unknown, init: RequestInit = {}): Promise<T> {
  return apiFetch<T>(url, {
    ...init,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export default API;
