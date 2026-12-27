import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, type TestAppContext } from './helpers.js';

async function signupFan(ctx: TestAppContext, email: string, name: string) {
  const res = await request(ctx.instance.app).post('/api/auth/signup').send({
    email,
    password: 'Password123!',
    name,
  });
  return res.body.token as string;
}

describe('Predictions Engine & Leaderboard', () => {
  let ctx: TestAppContext;

  beforeEach(async () => {
    ctx = await createTestApp({ totalOvers: 5 });
  });

  afterEach(async () => {
    await ctx.cleanup();
  });

  it('scores exact (10), adjacent (3), and miss (0) and ranks leaderboard', async () => {
    const alice = await signupFan(ctx, 'alice@test.com', 'Alice');
    const bob = await signupFan(ctx, 'bob@test.com', 'Bob');
    const carol = await signupFan(ctx, 'carol@test.com', 'Carol');

    // Predict over 1 before any ball is bowled
    const p1 = await request(ctx.instance.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${alice}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });
    const p2 = await request(ctx.instance.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${bob}`)
      .send({ innings: 1, over: 1, bucket: '0-5' });
    const p3 = await request(ctx.instance.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${carol}`)
      .send({ innings: 1, over: 1, bucket: '11+' });

    expect(p1.status).toBe(201);
    expect(p2.status).toBe(201);
    expect(p3.status).toBe(201);

    // Complete over 1 with exactly 4 runs (bucket '0-5')
    const runsPerBall = [1, 0, 2, 0, 1, 0];
    for (const r of runsPerBall) {
      await ctx.instance.simulator.simulateNextBall('demo', {
        runs: r,
        extras: 0,
        extraType: 'none',
        isLegal: true,
        isWicket: false,
        wicketType: null,
      });
    }

    const lbRes = await request(ctx.instance.app).get('/api/matches/demo/leaderboard');
    expect(lbRes.status).toBe(200);
    const lb = lbRes.body.leaderboard as Array<{
      rank: number;
      name: string;
      totalPoints: number;
      exactHits: number;
      adjacentHits: number;
    }>;
    expect(lb).toHaveLength(3);
    expect(lb[0]).toMatchObject({ rank: 1, name: 'Bob', totalPoints: 10, exactHits: 1 });
    expect(lb[1]).toMatchObject({ rank: 2, name: 'Alice', totalPoints: 3, adjacentHits: 1 });
    expect(lb[2]).toMatchObject({ rank: 3, name: 'Carol', totalPoints: 0 });
  });

  it('rejects duplicate predictions and predictions for already-started overs', async () => {
    const token = await signupFan(ctx, 'fan1@test.com', 'Fan One');

    const first = await request(ctx.instance.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${token}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });
    expect(first.status).toBe(201);

    // Duplicate
    const dup = await request(ctx.instance.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${token}`)
      .send({ innings: 1, over: 1, bucket: '11+' });
    expect(dup.status).toBe(409);

    // Start over 1
    await ctx.instance.simulator.simulateNextBall('demo');

    // Late prediction for over 1 must fail
    const late = await request(ctx.instance.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${token}`)
      .send({ innings: 1, over: 1, bucket: '0-5' });
    expect(late.status).toBe(409);

    // Over 2 is still open
    const nextOver = await request(ctx.instance.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${token}`)
      .send({ innings: 1, over: 2, bucket: '6-10' });
    expect(nextOver.status).toBe(201);
  });

  it('handles concurrent duplicate predictions and over-start race atomically', async () => {
    const token = await signupFan(ctx, 'racer@test.com', 'Racer');

    // Fire 5 simultaneous identical predictions for over 2
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        request(ctx.instance.app)
          .post('/api/matches/demo/predictions')
          .set('Authorization', `Bearer ${token}`)
          .send({ innings: 1, over: 2, bucket: '11+' }),
      ),
    );
    const created = results.filter((r) => r.status === 201);
    const rejected = results.filter((r) => r.status === 409);
    expect(created).toHaveLength(1);
    expect(rejected).toHaveLength(4);

    // Race a prediction for over 1 against ball 1 starting over 1
    const otherToken = await signupFan(ctx, 'racer2@test.com', 'Racer Two');
    const [predRace, simRace] = await Promise.all([
      request(ctx.instance.app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${otherToken}`)
        .send({ innings: 1, over: 1, bucket: '0-5' }),
      ctx.instance.simulator.simulateNextBall('demo'),
    ]);
    expect(simRace).not.toBeNull();
    // Must be cleanly serialized: either accepted before ball 1 (201) or rejected after ball 1 (409)
    expect([201, 409]).toContain(predRace.status);
  });
});
