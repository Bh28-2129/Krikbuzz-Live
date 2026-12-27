import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, TEST_ADMIN, type TestAppContext } from './helpers.js';

describe('Authentication & Authorization', () => {
  let ctx: TestAppContext;

  beforeEach(async () => {
    ctx = await createTestApp();
  });

  afterEach(async () => {
    await ctx.cleanup();
  });

  it('GET /api/health returns {"status":"ok"}', async () => {
    const res = await request(ctx.instance.app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('signs up a new fan and ignores client-supplied admin role', async () => {
    const res = await request(ctx.instance.app)
      .post('/api/auth/signup')
      .send({
        email: 'fan@example.com',
        password: 'SecurePass123',
        name: 'Fan',
        role: 'admin',
      });

    expect(res.status).toBe(201);
    expect(res.body.token).toBeTruthy();
    expect(res.body.user).toMatchObject({
      email: 'fan@example.com',
      name: 'Fan',
      role: 'fan',
    });
    expect(res.body.user.id).toBeTruthy();
    expect(res.body.user.passwordHash).toBeUndefined();
  });

  it('prevents duplicate email registration', async () => {
    await request(ctx.instance.app).post('/api/auth/signup').send({
      email: 'dup@example.com',
      password: 'SecurePass123',
      name: 'First',
    });

    const dup = await request(ctx.instance.app).post('/api/auth/signup').send({
      email: 'DUP@example.com',
      password: 'SecurePass123',
      name: 'Second',
    });
    expect(dup.status).toBe(409);
  });

  it('logs in with valid credentials and rejects invalid credentials', async () => {
    await request(ctx.instance.app).post('/api/auth/signup').send({
      email: 'user@example.com',
      password: 'SecurePass123',
      name: 'Cricket Fan',
    });

    const ok = await request(ctx.instance.app).post('/api/auth/login').send({
      email: 'user@example.com',
      password: 'SecurePass123',
    });
    expect(ok.status).toBe(200);
    expect(ok.body.token).toBeTruthy();
    expect(ok.body.user.role).toBe('fan');

    const bad = await request(ctx.instance.app).post('/api/auth/login').send({
      email: 'user@example.com',
      password: 'WrongPassword',
    });
    expect(bad.status).toBe(401);
  });

  it('rejects unauthenticated requests to protected endpoints', async () => {
    const predRes = await request(ctx.instance.app)
      .post('/api/matches/demo/predictions')
      .send({ innings: 1, over: 1, bucket: '6-10' });
    expect(predRes.status).toBe(401);

    const chatRes = await request(ctx.instance.app)
      .post('/api/matches/demo/chat')
      .send({ text: 'Hello!' });
    expect(chatRes.status).toBe(401);

    const simRes = await request(ctx.instance.app).post('/api/matches/demo/simulate');
    expect(simRes.status).toBe(401);
  });

  it('enforces admin-only access on POST /api/matches/:id/simulate', async () => {
    const fanRes = await request(ctx.instance.app).post('/api/auth/signup').send({
      email: 'normal@example.com',
      password: 'SecurePass123',
      name: 'Normal Fan',
    });
    const fanToken = fanRes.body.token as string;

    const forbidden = await request(ctx.instance.app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${fanToken}`);
    expect(forbidden.status).toBe(403);

    const adminLogin = await request(ctx.instance.app).post('/api/auth/login').send({
      email: TEST_ADMIN.email,
      password: TEST_ADMIN.password,
    });
    expect(adminLogin.status).toBe(200);
    expect(adminLogin.body.user.role).toBe('admin');

    const allowed = await request(ctx.instance.app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminLogin.body.token}`);
    expect(allowed.status).toBe(201);
    expect(allowed.body.ball.seq).toBe(1);
  });
});
