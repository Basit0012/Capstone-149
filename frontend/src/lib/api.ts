import { env } from './env';
import { supabase } from './supabase';

export type ApiErrorDetail = { path: string; message: string };

/** An error response from the API, in its documented shape. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: ApiErrorDetail[] = [],
    readonly requestId?: string
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export type Page<T> = { data: T[]; page: { page: number; pageSize: number; total: number } };

type Query = Record<string, string | number | boolean | null | undefined>;

export function withQuery(path: string, query?: Query): string {
  if (!query) return path;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== '') params.set(k, String(v));
  }
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

async function accessToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

async function request<T>(method: string, path: string, body?: unknown, opts: { auth?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.auth !== false) {
    const token = await accessToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetch(`${env.apiUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Could not reach the server. Check your connection and try again.');
  }

  const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok) {
    const err = (json?.error ?? {}) as { code?: string; message?: string; details?: ApiErrorDetail[]; requestId?: string };
    throw new ApiError(
      res.status,
      err.code ?? 'INTERNAL',
      err.message ?? `Request failed (${res.status})`,
      err.details ?? [],
      err.requestId ?? res.headers.get('x-request-id') ?? undefined
    );
  }
  return json as T;
}

/** Thin typed client for /api/v1. Single records come back unwrapped. */
export const api = {
  get: async <T>(path: string, query?: Query) => (await request<{ data: T }>('GET', withQuery(path, query))).data,
  list: <T>(path: string, query?: Query) => request<Page<T>>('GET', withQuery(path, query)),
  raw: <T>(method: string, path: string, body?: unknown) => request<T>(method, path, body),
  post: async <T>(path: string, body: unknown = {}) => (await request<{ data: T }>('POST', path, body)).data,
  put: async <T>(path: string, body: unknown) => (await request<{ data: T }>('PUT', path, body)).data,
  patch: async <T>(path: string, body: unknown) => (await request<{ data: T }>('PATCH', path, body)).data,
  del: async <T>(path: string) => (await request<{ data: T }>('DELETE', path)).data,
  /** Public endpoints: never send the session token. */
  publicGet: async <T>(path: string, query?: Query) =>
    (await request<{ data: T }>('GET', withQuery(path, query), undefined, { auth: false })).data,
};

/** Human message for any thrown value. */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Something went wrong.';
}
