import { POST } from '../app/api/track/route';

jest.mock('@supabase/supabase-js', () => ({
  createClient: jest.fn(() => ({
    from: jest.fn(() => ({ insert: jest.fn().mockResolvedValue({ error: null }) })),
  })),
}));

describe('POST /api/track', () => {
  it('accepts a valid event and reports ok', async () => {
    const req = new Request('http://localhost/api/track', {
      method: 'POST',
      body: JSON.stringify({ event: 'llm.call', value: 42 }),
    });

    const res = await POST(req as any);

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ ok: true, event: 'llm.call', value: 42 });
  });

  it('defaults missing fields to unknown/1', async () => {
    const req = new Request('http://localhost/api/track', {
      method: 'POST',
      body: JSON.stringify({}),
    });

    const res = await POST(req as any);

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ ok: true, event: 'unknown', value: 1 });
  });

  it('coerces a non-numeric value to 1', async () => {
    const req = new Request('http://localhost/api/track', {
      method: 'POST',
      body: JSON.stringify({ event: 'slow', value: 'nope' }),
    });

    const res = await POST(req as any);

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ ok: true, event: 'slow', value: 1 });
  });

  it('returns 500 when the log insert fails', async () => {
    jest.resetModules();
    jest.doMock('@supabase/supabase-js', () => ({
      createClient: jest.fn(() => ({
        from: jest.fn(() => ({ insert: () => Promise.reject(new Error('boom')) })),
      })),
    }));
    const { POST: failingPOST } = await import('../app/api/track/route');

    const req = new Request('http://localhost/api/track', {
      method: 'POST',
      body: JSON.stringify({ event: 'x', value: 1 }),
    });

    const res = await failingPOST(req as any);

    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toMatchObject({ ok: false });
  });
});
