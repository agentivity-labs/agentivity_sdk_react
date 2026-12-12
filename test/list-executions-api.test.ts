import { describe, expect, it, vi } from 'vitest';
import { AgentivityHttpCore } from '../src/client/http-core.js';
import { RunsApi } from '../src/client/api/runs-api.js';

const jsonResponse = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('RunsApi.listExecutions', () => {
  it('asks for the executions of one user of a key, by state and date, a page at a time, and reads who started each', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse({
        total: 3,
        skip: 1,
        take: 1,
        executions: [
          {
            executionId: 'e2',
            entityId: 'trip-team',
            entityName: 'Trip Manager Team',
            state: 'paused',
            startedBy: 'Lea',
            startedById: 'app:k1:lea482913',
            startedByKind: 'appUser',
            keyId: 'k1',
            userId: 'lea482913',
            channels: { chat: 't2' },
            question: 'Which hotel?',
            questions: 1,
          },
        ],
      }),
    );
    const page = await new RunsApi(new AgentivityHttpCore({ baseUrl: 'https://api.example.com', fetchImpl })).listExecutions({
      states: ['active', 'paused'],
      entityId: 'trip-team',
      userId: 'lea482913',
      keyId: 'k1',
      from: new Date('2026-12-01T00:00:00Z'),
      to: '2026-12-31T00:00:00Z',
      skip: 1,
      take: 1,
    });

    const url = new URL(fetchImpl.mock.calls[0]![0] as string);
    expect(url.pathname).toBe('/api/v1/executions');
    expect(url.searchParams.getAll('state')).toEqual(['active', 'paused']);
    expect(url.searchParams.get('entity')).toBe('trip-team');
    expect(url.searchParams.get('userId')).toBe('lea482913');
    expect(url.searchParams.get('keyId')).toBe('k1');
    expect(url.searchParams.get('from')).toBe('2026-12-01T00:00:00.000Z');
    expect(url.searchParams.get('to')).toBe('2026-12-31T00:00:00Z');
    expect(url.searchParams.get('skip')).toBe('1');
    expect(url.searchParams.get('take')).toBe('1');

    expect(page.total).toBe(3);
    expect(page.skip).toBe(1);
    expect(page.take).toBe(1);
    const lea = page.executions[0]!;
    expect(lea.startedByKind).toBe('appUser');
    expect(lea.userId).toBe('lea482913');
    expect(lea.keyId).toBe('k1');
    expect(lea.channels['chat']).toBe('t2');
    expect(lea.questions).toBe(1);
  });

  it('asks for all of them when nothing is filtered', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ total: 0, executions: [] }));
    const page = await new RunsApi(new AgentivityHttpCore({ baseUrl: 'https://api.example.com', fetchImpl })).listExecutions();

    expect(new URL(fetchImpl.mock.calls[0]![0] as string).search).toBe('');
    expect(page).toEqual({ executions: [], total: 0, skip: 0, take: undefined });
  });
});
