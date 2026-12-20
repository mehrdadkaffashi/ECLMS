export interface ApiHeaders {
  Authorization?: string;
  [key: string]: string | undefined;
}

export interface ApiResponseEnvelope<T = unknown> {
  success: boolean;
  data?: T;
  error?: { message: string; code?: string };
}

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  constructor(message: string, status: number, code?: string) { super(message); this.name = 'ApiError'; this.status = status; this.code = code; }
}

let unauthorizedHandler: (() => Promise<string | null>) | null = null;
const API_TIMEOUT_MS = 30_000;

export function setUnauthorizedHandler(handler: (() => Promise<string | null>) | null): void {
  unauthorizedHandler = handler;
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

function buildHeaders(
  body: BodyInit | null | undefined,
  optionsHeaders?: Record<string, string>,
  authHeaders?: Record<string, string>,
): Record<string, string> {
  const merged: Record<string, string> = { ...authHeaders, ...optionsHeaders };
  if (typeof FormData !== 'undefined' && body instanceof FormData) {
    for (const key of Object.keys(merged)) {
      if (key.toLowerCase() === 'content-type') delete merged[key];
    }
  }
  return merged;
}

export async function api<T = unknown>(
  path: string,
  options: RequestInit & { headers?: Record<string, string> } = {},
  authHeaders?: Record<string, string>,
): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), API_TIMEOUT_MS);
  const abortCaller = () => controller.abort();
  options.signal?.addEventListener('abort', abortCaller, { once: true });
  const merged = {
    ...options,
    credentials: 'include' as RequestCredentials,
    signal: controller.signal,
    headers: buildHeaders(options.body, options.headers, authHeaders),
  };
  let res: Response;
  try {
    res = await fetch(path, merged);
    if (res.status === 401 && unauthorizedHandler && !path.includes('/auth/')) {
      const refreshed = await unauthorizedHandler();
      if (refreshed) res = await fetch(path, { ...merged, headers: { ...merged.headers, Authorization: `Bearer ${refreshed}` } });
    }
  } catch (error: unknown) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error('Backend request timed out or was cancelled. Check the API service and try again.');
    }
    throw new Error('Backend unavailable. Start Docker Compose and try again.');
  } finally {
    window.clearTimeout(timeout);
    options.signal?.removeEventListener('abort', abortCaller);
  }
  let data: ApiResponseEnvelope<T>;
  if (typeof res.text === 'function') {
    const body = await res.text();
    if (!body.trim()) {
      throw new Error(`Backend returned an empty response (${res.status}). Start Docker Compose and try again.`);
    }
    try {
      data = JSON.parse(body) as ApiResponseEnvelope<T>;
    } catch {
      throw new Error(`Backend returned an invalid response (${res.status}). Check the API service logs.`);
    }
  } else {
    // Lightweight test doubles may expose json() without text().
    data = (await res.json()) as ApiResponseEnvelope<T>;
  }
  if (res.ok === false || !data.success) {
    throw new ApiError(data.error?.message || `Request failed (${res.status})`, res.status, data.error?.code);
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
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), API_TIMEOUT_MS);
  const abortCaller = () => controller.abort();
  options.signal?.addEventListener('abort', abortCaller, { once: true });
  const request = {
    ...options,
    credentials: 'include' as RequestCredentials,
    signal: controller.signal,
    headers: buildHeaders(options.body, options.headers, authHeaders),
  };
  try {
    let response = await fetch(path, request);
    if (response.status === 401 && unauthorizedHandler && !path.includes('/auth/')) {
      const refreshed = await unauthorizedHandler();
      if (refreshed) {
        response = await fetch(path, {
          ...request,
          headers: { ...request.headers, Authorization: `Bearer ${refreshed}` },
        });
      }
    }
    return response;
  } catch (error: unknown) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error('Backend request timed out or was cancelled. Check the API service and try again.');
    }
    throw new Error('Backend unavailable. Start Docker Compose and try again.');
  } finally {
    window.clearTimeout(timeout);
    options.signal?.removeEventListener('abort', abortCaller);
  }
}
