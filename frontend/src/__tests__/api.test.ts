import { describe, it, expect, vi, afterEach } from 'vitest';
import { api, raw, setUnauthorizedHandler, ApiError } from '../api';

describe('api()', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    setUnauthorizedHandler(null);
  });

  it('returns data.data on success', async () => {
    const mockData = { id: '1', title: 'Test' };
    globalThis.fetch = vi.fn().mockResolvedValue({
      json: async () => ({ success: true, data: mockData }),
    });

    const result = await api<{ id: string; title: string }>('/test', {}, { Authorization: 'Bearer tok' });
    expect(result).toEqual(mockData);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      '/test',
      expect.objectContaining({
        headers: { Authorization: 'Bearer tok' },
      })
    );
  });

  it('throws on failure envelope', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      json: async () => ({ success: false, error: { message: 'bad request' } }),
    });

    await expect(api('/fail')).rejects.toThrow('bad request');
  });

  it('caller headers override auth headers', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      json: async () => ({ success: true, data: null }),
    });

    await api('/test', { headers: { 'Content-Type': 'application/json' } }, { Authorization: 'Bearer tok' });
    const calledWith = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0]?.[1];
    expect(calledWith.headers).toEqual({
      Authorization: 'Bearer tok',
      'Content-Type': 'application/json',
    });
  });

  it('refreshes once after a 401 and retries with the new access token', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ status: 401, text: async () => JSON.stringify({ success: false, error: { message: 'expired' } }) })
      .mockResolvedValueOnce({ status: 200, text: async () => JSON.stringify({ success: true, data: { ok: true } }) });
    globalThis.fetch = fetchMock;
    setUnauthorizedHandler(async () => 'fresh-token');

    await expect(api('/protected', {}, { Authorization: 'Bearer old-token' })).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]?.[1].headers.Authorization).toBe('Bearer fresh-token');
  });

  it('exposes HTTP status and error code for conflict handling', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      status: 409,
      text: async () => JSON.stringify({ success: false, error: { message: 'stale version', code: 'CONFLICT' } }),
    });
    await expect(api('/contract')).rejects.toMatchObject({ status: 409, code: 'CONFLICT' } satisfies Partial<ApiError>);
  });

  it('rejects an unsuccessful HTTP status even when the envelope is malformed', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      status: 503,
      ok: false,
      text: async () => JSON.stringify({ success: true, data: { ignored: true } }),
    });
    await expect(api('/unavailable')).rejects.toMatchObject({ status: 503 });
  });

  it('strips Content-Type headers when sending FormData', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      status: 200,
      ok: true,
      text: async () => JSON.stringify({ success: true, data: { uploaded: true } }),
    });
    globalThis.fetch = fetchMock;
    const fd = new FormData();
    fd.append('file', new Blob(['hello'], { type: 'text/plain' }), 'a.txt');

    await api('/upload', { method: 'POST', body: fd, headers: { 'content-type': 'application/json' } }, { Authorization: 'Bearer tok', 'Content-Type': 'application/json' });
    const sentHeaders = fetchMock.mock.calls[0]?.[1].headers as Record<string, string>;
    expect(sentHeaders.Authorization).toBe('Bearer tok');
    expect(sentHeaders['Content-Type']).toBeUndefined();
    expect(sentHeaders['content-type']).toBeUndefined();
  });
});

describe('raw()', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('returns Response without parsing JSON', async () => {
    const mockRes = new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
    globalThis.fetch = vi.fn().mockResolvedValue(mockRes);

    const res = await raw('/download', {}, { Authorization: 'Bearer tok' });
    expect(res.status).toBe(200);
    expect(globalThis.fetch).toHaveBeenCalled();
  });
});
