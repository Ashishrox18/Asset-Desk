import assert from 'node:assert/strict';
import test from 'node:test';

test('copilotChat and paginated suggestion queue client build expected requests', async () => {
  const calls: { url: string; method: string; body?: string }[] = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method || 'GET';
    calls.push({ url, method, body: typeof init?.body === 'string' ? init.body : undefined });

    if (url.includes('/copilot/chat')) {
      return new Response(
        JSON.stringify({
          answer: 'AD-1003 has 1 open issue.',
          tool_used: 'explain_device_issue',
          applied_filters: { asset_tag: 'AD-1003' },
          data_source: 'devices + data_quality_issues',
          provider: 'mock',
          is_mock: true,
          metrics: [],
          devices: [],
          issues: [],
          suggestions: [],
          actions: [],
          total_matching: 1,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.includes('/ai/suggestions/queue')) {
      return new Response(
        JSON.stringify({
          items: [],
          pagination: { page: 2, page_size: 20, total_items: 25, total_pages: 2 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(JSON.stringify({ total_open: 150 }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  const { api } = await import('../src/api/client.ts');

  const chatRes = await api.copilotChat({
    message: 'Why is this device flagged?',
    context: { active_section: 'devices', selected_asset_tag: 'AD-1003' },
  });
  assert.equal(chatRes.tool_used, 'explain_device_issue');
  assert.match(calls[0].body ?? '', /AD-1003/);

  const queueRes = await api.getSuggestionsQueue({
    review_status: 'pending',
    issue_type: 'inconsistent_country',
    search: 'AD-10',
    page: 2,
    page_size: 20,
  });
  assert.equal(queueRes.pagination.page, 2);
  assert.match(calls[1].url, /page=2/);
  assert.match(calls[1].url, /issue_type=inconsistent_country/);
  assert.match(calls[1].url, /search=AD-10/);
});
