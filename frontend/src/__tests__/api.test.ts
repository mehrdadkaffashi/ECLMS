import { describe, it, expect, vi, afterEach } from 'vitest';
import { api, raw } from '../api';

describe('api()', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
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
    const calledWith = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0][1];
    expect(calledWith.headers).toEqual({
      Authorization: 'Bearer tok',
      'Content-Type': 'application/json',
    });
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
