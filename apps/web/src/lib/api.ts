import type { ApiErrorBody, Upload } from '@chatit/shared';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

let onUnauthorized: (() => void) | undefined;

/** Called when any request comes back 401 (e.g. the session expired). */
export function setUnauthorizedHandler(handler: () => void) {
  onUnauthorized = handler;
}

interface RequestOptions extends Omit<RequestInit, 'body'> {
  json?: unknown;
}

/** JSON fetch against /api. Auth is the httpOnly session cookie, so there are no tokens to manage. */
export async function api<T>(path: string, { json, headers, ...init }: RequestOptions = {}): Promise<T> {
  const requestHeaders = new Headers(headers);
  if (json !== undefined) requestHeaders.set('Content-Type', 'application/json');

  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      ...init,
      headers: requestHeaders,
      body: json === undefined ? undefined : JSON.stringify(json),
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(0, "Can't reach the server. Check your connection.");
  }

  if (response.status === 204) return undefined as T;
  const body = (await response.json().catch(() => null)) as (T & Partial<ApiErrorBody>) | null;

  if (!response.ok) {
    if (response.status === 401) onUnauthorized?.();
    throw new ApiError(response.status, body?.error ?? `Request failed (${response.status})`, body?.details);
  }
  return body as T;
}

interface UploadOptions {
  path?: string;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}

/** Uploads a file with progress reporting (fetch can't report upload progress). */
export function uploadFile<T = Upload>(file: File, { path = '/api/uploads', onProgress, signal }: UploadOptions = {}): Promise<T> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new ApiError(0, 'Upload cancelled'));
    const xhr = new XMLHttpRequest();
    xhr.open('POST', path);
    xhr.withCredentials = true;
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () => {
      signal?.removeEventListener('abort', abort);
      let body: unknown = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        // non-JSON error page
      }
      if (xhr.status >= 200 && xhr.status < 300) return resolve(body as T);
      if (xhr.status === 401) onUnauthorized?.();
      reject(new ApiError(xhr.status, (body as Partial<ApiErrorBody> | null)?.error ?? 'Upload failed'));
    };
    xhr.onerror = () => reject(new ApiError(0, 'Upload failed: network error'));
    xhr.onabort = () => reject(new ApiError(0, 'Upload cancelled'));
    const abort = () => xhr.abort();
    signal?.addEventListener('abort', abort, { once: true });
    const form = new FormData();
    form.append('file', file);
    xhr.send(form);
  });
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return 'Something went wrong';
}
