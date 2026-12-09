import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const getSession = vi.fn();
vi.mock('@/lib/supabase', () => ({ supabase: { auth: { getSession: () => getSession() } } }));

const { api, ApiError, errorMessage, withQuery } = await import('@/lib/api');

const fetchMock = vi.fn();
const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  getSession.mockResolvedValue({ data: { session: { access_token: 'tok-1' } } });
});
afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

describe('withQuery', () => {
  it('drops empty values and encodes the rest', () => {
    expect(withQuery('/x', { a: 'b c', n: 0, empty: '', nil: null, u: undefined, t: true })).toBe('/x?a=b+c&n=0&t=true');
    expect(withQuery('/x')).toBe('/x');
    expect(withQuery('/x', { empty: '' })).toBe('/x');
  });
});

describe('api client', () => {
  it('sends the session token and unwraps { data }', async () => {
    fetchMock.mockResolvedValue(json(200, { data: { id: 1 } }));
    await expect(api.get('/me')).resolves.toEqual({ id: 1 });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/v1/me');
    expect(init.headers.Authorization).toBe('Bearer tok-1');
  });

  it('never sends the token on public calls', async () => {
    fetchMock.mockResolvedValue(json(200, { data: { result: 'VALID' } }));
    await api.publicGet('/public/verify/MV-2026-000001', { s: 'abc' });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/v1/public/verify/MV-2026-000001?s=abc');
    expect(init.headers.Authorization).toBeUndefined();
    expect(getSession).not.toHaveBeenCalled();
  });

  it('sends JSON bodies', async () => {
    fetchMock.mockResolvedValue(json(201, { data: { ok: true } }));
    await api.post('/x', { a: 1 });
    const [, init] = fetchMock.mock.calls[0]!;
    expect(init.method).toBe('POST');
    expect(init.headers['Content-Type']).toBe('application/json');
    expect(init.body).toBe('{"a":1}');
  });

  it('keeps the page envelope for lists', async () => {
    fetchMock.mockResolvedValue(json(200, { data: [1], page: { page: 1, pageSize: 20, total: 1 } }));
    await expect(api.list('/x', { page: 1 })).resolves.toEqual({ data: [1], page: { page: 1, pageSize: 20, total: 1 } });
  });

  it('turns error envelopes into ApiError with details and request id', async () => {
    fetchMock.mockResolvedValue(
      json(422, { error: { code: 'VALIDATION_FAILED', message: 'Bad input', details: [{ path: 'serial', message: 'Required' }], requestId: 'req-9' } })
    );
    const err = await api.post('/x', {}).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 422, code: 'VALIDATION_FAILED', message: 'Bad input', requestId: 'req-9' });
    expect((err as InstanceType<typeof ApiError>).details).toEqual([{ path: 'serial', message: 'Required' }]);
  });

  it('handles non-JSON failures and network errors', async () => {
    fetchMock.mockResolvedValueOnce(new Response('oops', { status: 502 }));
    await expect(api.get('/x')).rejects.toMatchObject({ status: 502, code: 'INTERNAL' });
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(api.get('/x')).rejects.toMatchObject({ status: 0, code: 'NETWORK' });
  });

  it('errorMessage handles any thrown value', () => {
    expect(errorMessage(new ApiError(400, 'X', 'From API'))).toBe('From API');
    expect(errorMessage(new Error('plain'))).toBe('plain');
    expect(errorMessage('weird')).toBe('Something went wrong.');
  });
});
