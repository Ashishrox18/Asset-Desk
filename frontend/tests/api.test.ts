import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError } from '../src/api/client.ts';

test('api client builds search/filter query parameters and handles approval & validation errors', async () => {
  const calls: { url: string; method: string; body?: string }[] = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method || 'GET';
    calls.push({ url, method, body: typeof init?.body === 'string' ? init.body : undefined });

    if (url.includes('/devices?')) {
      return new Response(
        JSON.stringify({
          items: [],
          pagination: { page: 2, page_size: 20, total_items: 50, total_pages: 3 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.endsWith('/approve')) {
      return new Response(
        JSON.stringify({ id: 's1', review_status: 'approved' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Warranty end date cannot be earlier than purchase date.',
        },
      }),
      { status: 422, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  const { api } = await import('../src/api/client.ts');

  const listRes = await api.getDevices({
    search: 'ThinkPad',
    country: 'Germany',
    page: 2,
    page_size: 20,
  });
  assert.equal(listRes.pagination.page, 2);
  assert.match(calls[0].url, /search=ThinkPad/);
  assert.match(calls[0].url, /country=Germany/);

  const approved = await api.approveSuggestion('s1', 'Reviewer');
  assert.equal(approved.review_status, 'approved');
  assert.equal(calls[1].method, 'POST');

  await assert.rejects(
    () => api.updateDevice('AD-1001', { warranty_end: '2020-01-01' }),
    (err: unknown) =>
      err instanceof ApiError &&
      err.status === 422 &&
      err.code === 'VALIDATION_ERROR'
  );
});
