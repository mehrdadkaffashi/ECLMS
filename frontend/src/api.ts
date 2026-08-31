export interface ApiHeaders {
  Authorization?: string;
  [key: string]: string | undefined;
}

export interface ApiResponseEnvelope<T = unknown> {
  success: boolean;
  data?: T;
  error?: { message: string; code?: string };
}

/**
 * Shared authenticated fetch for the ECLMS frontend.
 *
 * Handles the standard response envelope:
 *   { success: true, data: T }  -> returns T
 *   { success: false, error }    -> throws Error
 *
 * Use `raw()` for non-JSON responses (file downloads, login, etc.).
 *
 * `headers` are merged so caller-supplied headers (e.g. Content-Type)
 * take precedence over the base auth headers.
 */

export async function api<T = unknown>(
  path: string,
  options: RequestInit & { headers?: Record<string, string> } = {},
  authHeaders?: Record<string, string>,
): Promise<T> {
  const merged = {
    ...options,
    headers: { ...authHeaders, ...options.headers },
  };
  const res = await fetch(path, merged);
  const data = (await res.json()) as ApiResponseEnvelope<T>;
  if (!data.success) {
    throw new Error(data.error?.message || 'Request failed');
  }
  return data.data as T;
}

/**
 * Returns the raw Response object — use for non-JSON endpoints
 * (file downloads, login, streaming, etc.).
 */
export async function raw(
  path: string,
  options: RequestInit & { headers?: Record<string, string> } = {},
  authHeaders?: Record<string, string>,
): Promise<Response> {
  return fetch(path, {
    ...options,
    headers: { ...authHeaders, ...options.headers },
  });
}
