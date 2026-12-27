import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DEMO_MATCH_ID, DEMO_TEAMS } from '@krikbuzz/shared';
import { PrismaRepository } from '../src/repositories/prisma-repository.js';
import { createTestApp, TEST_ADMIN, type TestAppContext } from './helpers.js';
import request from 'supertest';

const TEST_DB_URL = process.env.TEST_DATABASE_URL?.trim() || '';
const describePg = TEST_DB_URL ? describe : describe.skip;

/**
 * Real PostgreSQL integration test suite.
 * Runs ONLY when TEST_DATABASE_URL is configured (never fakes passing results).
 *
 * Usage:
 *   TEST_DATABASE_URL="postgresql://..." npm run test --workspace=@krikbuzz/server
 */
describePg('PostgreSQL Integration Suite (TEST_DATABASE_URL)', () => {
  let repo: PrismaRepository;
  let ctx: TestAppContext;

  beforeAll(async () => {
    repo = new PrismaRepository(TEST_DB_URL);
    await repo.prisma.$queryRaw`SELECT 1`;
  });

  beforeEach(async () => {
    // Clean test state deterministically before each test
    await repo.prisma.chatMessage.deleteMany({});
    await repo.prisma.prediction.deleteMany({});
    await repo.prisma.ballEvent.deleteMany({});
    await repo.prisma.innings.deleteMany({});
    await repo.prisma.match.deleteMany({});
    await repo.prisma.user.deleteMany({});

    ctx = await createTestApp({ repo: new PrismaRepository(TEST_DB_URL), totalOvers: 5 });
  });

  afterAll(async () => {
    if (ctx) await ctx.cleanup();
    if (repo) await repo.close();
  });

  it('has expected composite indexes and unique constraints in pg_indexes', async () => {
    const indexes = await repo.prisma.$queryRaw<Array<{ indexname: string }>>`
      SELECT indexname FROM pg_indexes WHERE schemaname = 'public'
    `;
    const names = new Set(indexes.map((i) => i.indexname));
    expect(names.has('ball_events_match_id_seq_key')).toBe(true);
    expect(names.has('ball_events_match_id_innings_over_idx')).toBe(true);
    expect(names.has('predictions_match_id_user_id_innings_over_key')).toBe(true);
    expect(names.has('predictions_match_id_innings_over_is_scored_idx')).toBe(true);
    expect(names.has('chat_messages_match_id_created_at_idx')).toBe(true);
    expect(names.has('users_email_key')).toBe(true);
  });

  it('enforces sequence uniqueness under 10 concurrent ball writes via FOR UPDATE', async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        ctx.instance.simulator.simulateNextBall(DEMO_MATCH_ID),
      ),
    );
    const seqs = results.map((r) => r!.ball.seq).sort((a, b) => a - b);
    expect(seqs).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

    const persisted = await repo.getBallsSince(DEMO_MATCH_ID, 0);
    expect(persisted.map((b) => b.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('recovers last sequence after full backend + Prisma restart', async () => {
    await ctx.instance.simulator.simulateNextBall(DEMO_MATCH_ID);
    await ctx.instance.simulator.simulateNextBall(DEMO_MATCH_ID);
    await ctx.cleanup();

    const restarted = await createTestApp({
      repo: new PrismaRepository(TEST_DB_URL),
      totalOvers: 5,
    });
    const next = await restarted.instance.simulator.simulateNextBall(DEMO_MATCH_ID);
    expect(next!.ball.seq).toBe(3);

    const match = await restarted.repo.getMatchById(DEMO_MATCH_ID);
    expect(match?.lastSeq).toBe(3);
    await restarted.cleanup();
  });

  it('serializes prediction lock against over start and prevents double scoring', async () => {
    const fanRes = await request(ctx.instance.app).post('/api/auth/signup').send({
      email: 'pgfan@example.com',
      password: 'Password123!',
      name: 'PG Fan',
    });
    const token = fanRes.body.token as string;

    // Prediction before over 1 starts -> accepted
    const predRes = await request(ctx.instance.app)
      .post(`/api/matches/${DEMO_MATCH_ID}/predictions`)
      .set('Authorization', `Bearer ${token}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });
    expect(predRes.status).toBe(201);

    // Duplicate -> rejected by unique constraint
    const dupRes = await request(ctx.instance.app)
      .post(`/api/matches/${DEMO_MATCH_ID}/predictions`)
      .set('Authorization', `Bearer ${token}`)
      .send({ innings: 1, over: 1, bucket: '0-5' });
    expect(dupRes.status).toBe(409);

    // Complete over 1 with 8 runs (exact bucket '6-10' -> 10 pts)
    for (const r of [1, 2, 1, 2, 1, 1]) {
      await ctx.instance.simulator.simulateNextBall(DEMO_MATCH_ID, {
        runs: r,
        extras: 0,
        extraType: 'none',
        isLegal: true,
        isWicket: false,
        wicketType: null,
      });
    }

    // Late prediction for over 1 -> rejected
    const lateRes = await request(ctx.instance.app)
      .post(`/api/matches/${DEMO_MATCH_ID}/predictions`)
      .set('Authorization', `Bearer ${token}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });
    expect(lateRes.status).toBe(409);

    const lb1 = await repo.getLeaderboard(DEMO_MATCH_ID);
    expect(lb1[0].totalPoints).toBe(10);

    // Attempt to re-score already scored prediction -> 0 rows updated
    const updated = await repo.prisma.prediction.updateMany({
      where: { matchId: DEMO_MATCH_ID, innings: 1, over: 1, isScored: false },
      data: { points: 99, isScored: true },
    });
    expect(updated.count).toBe(0);

    const lb2 = await repo.getLeaderboard(DEMO_MATCH_ID);
    expect(lb2[0].totalPoints).toBe(10);

    // Confirm admin bootstrap works against Postgres
    const adminLogin = await request(ctx.instance.app).post('/api/auth/login').send({
      email: TEST_ADMIN.email,
      password: TEST_ADMIN.password,
    });
    expect(adminLogin.status).toBe(200);
    expect(adminLogin.body.user.role).toBe('admin');

    // Confirm teams match seed contract
    const match = await repo.getMatchById(DEMO_MATCH_ID);
    expect(match?.teamA).toBe(DEMO_TEAMS.home.name);
  });
});
