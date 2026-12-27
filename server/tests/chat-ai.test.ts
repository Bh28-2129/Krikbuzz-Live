import request from 'supertest';
import WebSocket from 'ws';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LlmClient } from '../src/ai/groq-client.js';
import type { WsServerMessage } from '@krikbuzz/shared';
import { createTestApp, type TestAppContext } from './helpers.js';

async function signupFan(ctx: TestAppContext, email: string, name: string) {
  const res = await request(ctx.instance.app).post('/api/auth/signup').send({
    email,
    password: 'Password123!',
    name,
  });
  return res.body.token as string;
}

describe('Live Fan Chat, Moderation & AI Features', () => {
  let ctx: TestAppContext;

  afterEach(async () => {
    if (ctx) await ctx.cleanup();
  });

  describe('with failing AI service (fallback mode)', () => {
    beforeEach(async () => {
      const failingLlm: LlmClient = {
        isConfigured: true,
        complete: async () => null, // Simulate Groq outage/timeout
      };
      ctx = await createTestApp({ llmClient: failingLlm });
    });

    it('rate limits chat at 5 messages per 10 seconds', async () => {
      const token = await signupFan(ctx, 'chatty@test.com', 'Chatty Fan');

      for (let i = 1; i <= 5; i++) {
        const res = await request(ctx.instance.app)
          .post('/api/matches/demo/chat')
          .set('Authorization', `Bearer ${token}`)
          .send({ text: `Great shot number ${i}!` });
        expect(res.status).toBe(201);
      }

      const sixth = await request(ctx.instance.app)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${token}`)
        .send({ text: 'One message too many' });
      expect(sixth.status).toBe(429);
    });

    it('rejects abusive content with HTTP 422 and never persists or broadcasts it', async () => {
      const token = await signupFan(ctx, 'mod@test.com', 'Mod Tester');

      const ws = new WebSocket(`${ctx.wsBaseUrl}?matchId=demo&since=0`);
      const receivedChat: WsServerMessage[] = [];
      await new Promise<void>((resolve) => ws.once('open', () => resolve()));
      ws.on('message', (data) => {
        const parsed = JSON.parse(data.toString()) as WsServerMessage;
        if (parsed.type === 'chat') receivedChat.push(parsed);
      });

      const abusive = await request(ctx.instance.app)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${token}`)
        .send({ text: 'you are a fucking idiot' });
      expect(abusive.status).toBe(422);

      const good = await request(ctx.instance.app)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${token}`)
        .send({ text: 'What a cover drive!' });
      expect(good.status).toBe(201);

      await new Promise((r) => setTimeout(r, 150));

      const historyRes = await request(ctx.instance.app).get('/api/matches/demo/chat');
      expect(historyRes.body.messages).toHaveLength(1);
      expect(historyRes.body.messages[0].text).toBe('What a cover drive!');

      expect(receivedChat).toHaveLength(1);
      ws.close();
    });

    it('persists fallback commentary when Groq fails without blocking live feed', async () => {
      const step = await ctx.instance.simulator.simulateNextBall('demo', {
        runs: 6,
        extras: 0,
        extraType: 'none',
        isLegal: true,
        isWicket: false,
        wicketType: null,
      });
      expect(step).not.toBeNull();

      // Wait briefly for async commentary persistence
      await new Promise((r) => setTimeout(r, 100));
      const ballsRes = await request(ctx.instance.app).get('/api/matches/demo/balls?since=0');
      expect(ballsRes.body.balls).toHaveLength(1);
      expect(ballsRes.body.balls[0].commentary).toContain('SIX');
      expect(ballsRes.body.balls[0].commentarySource).toBe('fallback');
    });

    it('answers Ask the Match with DB-grounded facts and refuses unknown questions', async () => {
      // Seed exact events: 4, 6, Wicket, 1
      await ctx.instance.simulator.simulateNextBall('demo', {
        runs: 4,
        extras: 0,
        extraType: 'none',
        isLegal: true,
        isWicket: false,
        wicketType: null,
      });
      await ctx.instance.simulator.simulateNextBall('demo', {
        runs: 6,
        extras: 0,
        extraType: 'none',
        isLegal: true,
        isWicket: false,
        wicketType: null,
      });
      await ctx.instance.simulator.simulateNextBall('demo', {
        runs: 0,
        extras: 0,
        extraType: 'none',
        isLegal: true,
        isWicket: true,
        wicketType: 'bowled',
      });

      const scoreRes = await request(ctx.instance.app)
        .post('/api/matches/demo/ask')
        .send({ question: 'What is the current score?' });
      expect(scoreRes.status).toBe(200);
      expect(scoreRes.body.grounded).toBe(true);
      expect(scoreRes.body.answer).toContain('10/1');

      const foursRes = await request(ctx.instance.app)
        .post('/api/matches/demo/ask')
        .send({ question: 'How many fours have been scored?' });
      expect(foursRes.body.grounded).toBe(true);
      expect(foursRes.body.answer).toContain('1 four');

      const bothRes = await request(ctx.instance.app)
        .post('/api/matches/demo/ask')
        .send({ question: 'How many fours and sixes have been scored?' });
      expect(bothRes.body.grounded).toBe(true);
      expect(bothRes.body.answer).toContain('1 four');
      expect(bothRes.body.answer).toContain('1 six');

      const wicketsRes = await request(ctx.instance.app)
        .post('/api/matches/demo/ask')
        .send({ question: 'How many wickets have fallen?' });
      expect(wicketsRes.body.grounded).toBe(true);
      expect(wicketsRes.body.answer).toContain('1 wicket');

      const topRes = await request(ctx.instance.app)
        .post('/api/matches/demo/ask')
        .send({ question: 'Who is the top scorer?' });
      expect(topRes.body.grounded).toBe(true);
      expect(topRes.body.answer).toContain('10 runs');

      // Off-topic / unavailable question must refuse
      const weatherRes = await request(ctx.instance.app)
        .post('/api/matches/demo/ask')
        .send({ question: 'What is the weather forecast at the stadium?' });
      expect(weatherRes.body.grounded).toBe(false);
      expect(weatherRes.body.source).toBe('refusal');
    });
  });

  describe('with slow/hanging AI commentary', () => {
    it('broadcasts ball immediately without waiting for slow AI commentary', async () => {
      const slowLlm: LlmClient = {
        isConfigured: true,
        complete: async () => {
          await new Promise((r) => setTimeout(r, 600));
          return 'Brilliant stroke straight down the ground.';
        },
      };
      ctx = await createTestApp({ llmClient: slowLlm });

      const start = performance.now();
      const step = await ctx.instance.simulator.simulateNextBall('demo', {
        runs: 4,
        extras: 0,
        extraType: 'none',
        isLegal: true,
        isWicket: false,
        wicketType: null,
      });
      const elapsedMs = performance.now() - start;

      expect(step).not.toBeNull();
      expect(elapsedMs).toBeLessThan(250); // Must NOT wait for 600ms AI call
      expect(step!.ball.commentarySource).toBe('pending');
    });
  });

  describe('with hallucinating LLM guardrails', () => {
    it('rejects LLM-invented statistics in Ask the Match and falls back to verified answer', async () => {
      const hallucinatingLlm: LlmClient = {
        isConfigured: true,
        complete: async () => 'They are cruising at 245/2 after 18.4 overs!',
      };
      ctx = await createTestApp({ llmClient: hallucinatingLlm });

      await ctx.instance.simulator.simulateNextBall('demo', {
        runs: 4,
        extras: 0,
        extraType: 'none',
        isLegal: true,
        isWicket: false,
        wicketType: null,
      });

      const res = await request(ctx.instance.app)
        .post('/api/matches/demo/ask')
        .send({ question: 'What is the current score?' });

      expect(res.status).toBe(200);
      expect(res.body.grounded).toBe(true);
      expect(res.body.source).toBe('deterministic');
      expect(res.body.answer).toContain('4/0');
      expect(res.body.answer).not.toContain('245');
    });
  });
});
