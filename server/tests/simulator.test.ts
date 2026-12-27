import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { InMemoryRepository } from '../src/repositories/in-memory-repository.js';
import { createTestApp, type TestAppContext } from './helpers.js';

describe('Cricket Simulator & Scoreboard Integrity', () => {
  let ctx: TestAppContext;

  beforeEach(async () => {
    ctx = await createTestApp({ totalOvers: 2 });
  });

  afterEach(async () => {
    await ctx.cleanup();
  });

  it('does not count wides and no-balls as legal deliveries', async () => {
    // Ball 1: legal 4
    await ctx.instance.simulator.simulateNextBall('demo', {
      runs: 4,
      extras: 0,
      extraType: 'none',
      isLegal: true,
      isWicket: false,
      wicketType: null,
    });
    // Ball 2: wide (illegal, 1 extra)
    await ctx.instance.simulator.simulateNextBall('demo', {
      runs: 0,
      extras: 1,
      extraType: 'wide',
      isLegal: false,
      isWicket: false,
      wicketType: null,
    });
    // Ball 3: no-ball with 2 bat runs (illegal, 1 extra + 2 bat)
    await ctx.instance.simulator.simulateNextBall('demo', {
      runs: 2,
      extras: 1,
      extraType: 'no_ball',
      isLegal: false,
      isWicket: false,
      wicketType: null,
    });
    // Ball 4: legal 1
    const last = await ctx.instance.simulator.simulateNextBall('demo', {
      runs: 1,
      extras: 0,
      extraType: 'none',
      isLegal: true,
      isWicket: false,
      wicketType: null,
    });

    expect(last).not.toBeNull();
    expect(last!.ball.seq).toBe(4);
    expect(last!.match.score.runs).toBe(4 + 1 + 3 + 1); // 9 total
    expect(last!.match.score.extras).toBe(2);
    expect(last!.match.score.legalBalls).toBe(2);
    expect(last!.match.score.overs).toBe('0.2');
    expect(last!.match.score.wickets).toBe(0);

    // Verify GET /api/matches/:id/balls?since=1 returns 2,3,4 in ascending order
    const res = await request(ctx.instance.app).get('/api/matches/demo/balls?since=1');
    expect(res.status).toBe(200);
    expect(res.body.balls.map((b: { seq: number }) => b.seq)).toEqual([2, 3, 4]);
  });

  it('completes over, transitions innings with target, and completes match', async () => {
    // Bowl 12 legal deliveries in innings 1 (2-over match) -> 24 runs (2 per ball)
    for (let i = 0; i < 12; i++) {
      await ctx.instance.simulator.simulateNextBall('demo', {
        runs: 2,
        extras: 0,
        extraType: 'none',
        isLegal: true,
        isWicket: false,
        wicketType: null,
      });
    }

    const mid = await ctx.instance.simulator.getMatchSummary('demo');
    expect(mid.currentInnings).toBe(2);
    expect(mid.target).toBe(25);
    expect(mid.innings).toHaveLength(2);
    expect(mid.innings[0].runs).toBe(24);
    expect(mid.innings[0].overs).toBe('2.0');
    expect(mid.innings[0].isCompleted).toBe(true);

    // Chase down 25 with 4 sixes + 1 single = 25 runs in 5 balls
    for (let i = 0; i < 4; i++) {
      await ctx.instance.simulator.simulateNextBall('demo', {
        runs: 6,
        extras: 0,
        extraType: 'none',
        isLegal: true,
        isWicket: false,
        wicketType: null,
      });
    }
    const finalStep = await ctx.instance.simulator.simulateNextBall('demo', {
      runs: 1,
      extras: 0,
      extraType: 'none',
      isLegal: true,
      isWicket: false,
      wicketType: null,
    });

    expect(finalStep!.matchCompleted).toBe(true);
    expect(finalStep!.match.status).toBe('completed');
    expect(finalStep!.match.winner).toBe(finalStep!.match.teamB);
    expect(finalStep!.match.resultText).toContain('won by 10 wickets');
  });

  it('handles sequence uniqueness under concurrent steps and resumes after restart', async () => {
    // Use shared persistent in-memory repository to simulate backend restart
    const sharedRepo = new InMemoryRepository();
    const firstBoot = await createTestApp({ repo: sharedRepo, totalOvers: 20 });

    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        firstBoot.instance.simulator.simulateNextBall('demo'),
      ),
    );
    const seqs = results.map((r) => r!.ball.seq).sort((a, b) => a - b);
    expect(seqs).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

    // Simulate backend shutdown (do NOT close sharedRepo? InMemoryRepository.close is a no-op)
    await firstBoot.cleanup();

    // Restart second backend instance pointing at the same DB
    const secondBoot = await createTestApp({ repo: sharedRepo, totalOvers: 20 });
    const nextBall = await secondBoot.instance.simulator.simulateNextBall('demo');
    expect(nextBall!.ball.seq).toBe(11);

    await secondBoot.cleanup();
  });
});
