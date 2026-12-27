import { afterEach, describe, expect, it } from 'vitest';
import type { AxiosAdapter, AxiosResponse } from 'axios';
import type { MatchSummaryDTO } from '@krikbuzz/shared';
import { api, apiClient, isMatchSummary } from '../src/services/api';

const originalAdapter = apiClient.defaults.adapter;

const VALID_MATCH: MatchSummaryDTO = {
  id: 'demo',
  title: 'Mumbai Strikers vs Bengaluru Blazers',
  teamA: 'Mumbai Strikers',
  teamAShort: 'MST',
  teamAColor: '#00E676',
  teamB: 'Bengaluru Blazers',
  teamBShort: 'BBL',
  teamBColor: '#38BDF8',
  totalOvers: 20,
  status: 'live',
  currentInnings: 1,
  lastSeq: 12,
  target: null,
  winner: null,
  resultText: null,
  battingTeam: 'Mumbai Strikers',
  bowlingTeam: 'Bengaluru Blazers',
  score: {
    runs: 18,
    wickets: 1,
    legalBalls: 12,
    overs: '2.0',
    runRate: 9.0,
    extras: 1,
    requiredRuns: null,
    remainingBalls: null,
    requiredRunRate: null,
  },
  innings: [],
  currentBatters: [],
  currentBowler: null,
  batters: [],
  bowlers: [],
  updatedAt: '2026-12-27T07:00:00.000Z',
  startedAt: '2026-12-27T06:55:00.000Z',
};

function mockAdapter(data: unknown, status = 200): AxiosAdapter {
  return async (config): Promise<AxiosResponse> => ({
    data,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    headers: {},
    config,
  });
}

afterEach(() => {
  apiClient.defaults.adapter = originalAdapter;
});

describe('isMatchSummary', () => {
  it('accepts a valid MatchSummaryDTO', () => {
    expect(isMatchSummary(VALID_MATCH)).toBe(true);
  });

  it('rejects String.prototype.match, primitives, null, undefined, and partial objects', () => {
    expect(isMatchSummary(String.prototype.match)).toBe(false);
    expect(isMatchSummary('<!doctype html><html></html>')).toBe(false);
    expect(isMatchSummary(null)).toBe(false);
    expect(isMatchSummary(undefined)).toBe(false);
    expect(isMatchSummary([])).toBe(false);
    expect(isMatchSummary({ id: 'demo' })).toBe(false);
    expect(isMatchSummary({ ...VALID_MATCH, score: null })).toBe(false);
  });
});

describe('api response validation against SPA HTML fallback and malformed data', () => {
  const htmlFallback = '<!doctype html><html lang="en"><body><div id="root"></div></body></html>';

  it('rejects HTML fallback on getMatch instead of returning String.prototype.match', async () => {
    apiClient.defaults.adapter = mockAdapter(htmlFallback);
    await expect(api.getMatch('demo')).rejects.toThrow(/non-JSON response/i);
  });

  it('rejects null/undefined/partial payloads on getMatch', async () => {
    apiClient.defaults.adapter = mockAdapter(null);
    await expect(api.getMatch('demo')).rejects.toThrow(/non-JSON response/i);

    apiClient.defaults.adapter = mockAdapter({ match: null });
    await expect(api.getMatch('demo')).rejects.toThrow(/Invalid match data/i);

    apiClient.defaults.adapter = mockAdapter({ match: String.prototype.match });
    await expect(api.getMatch('demo')).rejects.toThrow(/Invalid match data/i);
  });

  it('returns match cleanly when API responds with valid JSON', async () => {
    apiClient.defaults.adapter = mockAdapter({ match: VALID_MATCH });
    await expect(api.getMatch('demo')).resolves.toEqual(VALID_MATCH);
  });

  it('rejects HTML fallback on array and auth endpoints', async () => {
    apiClient.defaults.adapter = mockAdapter(htmlFallback);
    await expect(api.getBallsSince('demo', 0)).rejects.toThrow(/non-JSON response/i);
    await expect(api.getChatMessages('demo')).rejects.toThrow(/non-JSON response/i);
    await expect(api.getLeaderboard('demo')).rejects.toThrow(/non-JSON response/i);
    await expect(api.getMyPredictions('demo')).rejects.toThrow(/non-JSON response/i);
    await expect(api.listMatches()).rejects.toThrow(/non-JSON response/i);
    await expect(api.me()).rejects.toThrow(/non-JSON response/i);
    await expect(api.health()).rejects.toThrow(/non-JSON response/i);
    await expect(api.askMatch('demo', 'score?')).rejects.toThrow(/non-JSON response/i);
  });

  it('filters out invalid entries from listMatches', async () => {
    apiClient.defaults.adapter = mockAdapter({
      matches: [VALID_MATCH, null, 'bad', { id: 'partial' }],
    });
    const matches = await api.listMatches();
    expect(matches).toEqual([VALID_MATCH]);
  });

  it('rejects malformed auth user objects on me/login/signup', async () => {
    apiClient.defaults.adapter = mockAdapter({ token: 'abc', user: null });
    await expect(api.login({ email: 'a@b.com', password: 'secret' })).rejects.toThrow(
      /Invalid authentication response/i,
    );
    await expect(api.me()).rejects.toThrow(/Invalid user response/i);
  });
});
