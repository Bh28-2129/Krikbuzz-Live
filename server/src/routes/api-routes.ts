import { Router, type Request } from 'express';
import { z } from 'zod';
import { PREDICTION_BUCKETS } from '@krikbuzz/shared';
import type { AskMatchService } from '../ai/ask-match.js';
import type { ChatModerator } from '../ai/moderation.js';
import type { AppConfig } from '../config/env.js';
import { createAuthMiddleware } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/error-handler.js';
import type { AppRepository } from '../repositories/interfaces.js';
import type { AuthService } from '../services/auth-service.js';
import type { EventBus } from '../services/pubsub.js';
import type { RateLimiter } from '../services/rate-limiter.js';
import type { MatchSimulatorService } from '../simulator/match-simulator.js';
import { AppError } from '../utils/errors.js';

const signupSchema = z.object({
  email: z.string().trim().email('Valid email is required.'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters long.')
    .max(128),
  name: z.string().trim().min(1, 'Name is required.').max(80),
});

const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required.'),
  password: z.string().min(1, 'Password is required.'),
});

const predictionSchema = z.object({
  innings: z.coerce.number().int().min(1).max(2),
  over: z.coerce.number().int().min(1).max(50),
  bucket: z.enum(PREDICTION_BUCKETS),
});

const chatSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, 'Message cannot be empty.')
    .max(400, 'Message cannot exceed 400 characters.'),
});

const askSchema = z.object({
  question: z
    .string()
    .trim()
    .min(2, 'Please ask a question.')
    .max(300, 'Question is too long.'),
});

export interface ApiDeps {
  config: AppConfig;
  repo: AppRepository;
  authService: AuthService;
  simulator: MatchSimulatorService;
  eventBus: EventBus;
  rateLimiter: RateLimiter;
  moderator: ChatModerator;
  askService: AskMatchService;
}

function getParamId(req: Request): string {
  const raw = req.params.id;
  return Array.isArray(raw) ? raw[0] : String(raw);
}

export function createApiRouter(deps: ApiDeps): Router {
  const router = Router();
  const { requireAuth, requireAdmin } = createAuthMiddleware(deps.authService);

  // GET /api/health
  router.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // POST /api/auth/signup
  router.post(
    '/auth/signup',
    asyncHandler(async (req, res) => {
      // Never accept role from request body; signupSchema strips unknown fields
      const input = signupSchema.parse(req.body);
      const result = await deps.authService.signup(input);
      res.status(201).json(result);
    }),
  );

  // POST /api/auth/login
  router.post(
    '/auth/login',
    asyncHandler(async (req, res) => {
      const input = loginSchema.parse(req.body);
      const result = await deps.authService.login(input);
      res.json(result);
    }),
  );

  // GET /api/auth/me (helper for frontend session hydration)
  router.get(
    '/auth/me',
    requireAuth,
    asyncHandler(async (req, res) => {
      res.json({ user: req.user });
    }),
  );

  // GET /api/matches
  router.get(
    '/matches',
    asyncHandler(async (_req, res) => {
      const matches = await deps.simulator.listMatchSummaries();
      res.json({ matches });
    }),
  );

  // GET /api/matches/:id
  router.get(
    '/matches/:id',
    asyncHandler(async (req, res) => {
      const match = await deps.simulator.getMatchSummary(getParamId(req));
      res.json({ match });
    }),
  );

  // GET /api/matches/:id/balls?since=SEQUENCE_NUMBER
  router.get(
    '/matches/:id/balls',
    asyncHandler(async (req, res) => {
      const matchId = getParamId(req);
      const match = await deps.repo.getMatchById(matchId);
      if (!match) {
        throw new AppError(404, `Match '${matchId}' not found.`, 'MATCH_NOT_FOUND');
      }

      const rawSince = req.query.since;
      let since = 0;
      if (rawSince !== undefined && rawSince !== '') {
        const parsed = Number(rawSince);
        if (!Number.isFinite(parsed) || parsed < 0 || !Number.isInteger(parsed)) {
          throw new AppError(
            400,
            'Query parameter "since" must be a non-negative integer.',
            'INVALID_SINCE',
          );
        }
        since = parsed;
      }

      const rawLimit = req.query.limit;
      const limit =
        rawLimit !== undefined && rawLimit !== ''
          ? Math.min(5000, Math.max(1, Number(rawLimit) || 2000))
          : 2000;

      const balls = await deps.repo.getBallsSince(matchId, since, limit);
      res.json({ balls });
    }),
  );

  // GET /api/matches/:id/predictions (authenticated user's own predictions)
  router.get(
    '/matches/:id/predictions',
    requireAuth,
    asyncHandler(async (req, res) => {
      const matchId = getParamId(req);
      const match = await deps.repo.getMatchById(matchId);
      if (!match) {
        throw new AppError(404, `Match '${matchId}' not found.`, 'MATCH_NOT_FOUND');
      }
      const predictions = await deps.repo.getUserPredictions(matchId, req.user!.id);
      res.json({ predictions });
    }),
  );

  // POST /api/matches/:id/predictions
  router.post(
    '/matches/:id/predictions',
    requireAuth,
    asyncHandler(async (req, res) => {
      const matchId = getParamId(req);
      const input = predictionSchema.parse(req.body);
      const prediction = await deps.repo.createPredictionAtomic({
        matchId,
        userId: req.user!.id,
        innings: input.innings,
        over: input.over,
        bucket: input.bucket,
      });
      res.status(201).json({ prediction });
    }),
  );

  // GET /api/matches/:id/leaderboard
  router.get(
    '/matches/:id/leaderboard',
    asyncHandler(async (req, res) => {
      const matchId = getParamId(req);
      const match = await deps.repo.getMatchById(matchId);
      if (!match) {
        throw new AppError(404, `Match '${matchId}' not found.`, 'MATCH_NOT_FOUND');
      }
      const leaderboard = await deps.repo.getLeaderboard(matchId, 50);
      res.json({ leaderboard });
    }),
  );

  // GET /api/matches/:id/chat
  router.get(
    '/matches/:id/chat',
    asyncHandler(async (req, res) => {
      const matchId = getParamId(req);
      const match = await deps.repo.getMatchById(matchId);
      if (!match) {
        throw new AppError(404, `Match '${matchId}' not found.`, 'MATCH_NOT_FOUND');
      }
      const messages = await deps.repo.getRecentChatMessages(matchId, 100);
      res.json({ messages });
    }),
  );

  // POST /api/matches/:id/chat
  router.post(
    '/matches/:id/chat',
    requireAuth,
    asyncHandler(async (req, res) => {
      const matchId = getParamId(req);
      const match = await deps.repo.getMatchById(matchId);
      if (!match) {
        throw new AppError(404, `Match '${matchId}' not found.`, 'MATCH_NOT_FOUND');
      }

      const input = chatSchema.parse(req.body);

      // Rate limit: max 5 messages per user per 10 seconds
      const rl = await deps.rateLimiter.checkAndConsume(
        `chat:${matchId}:${req.user!.id}`,
        deps.config.CHAT_RATE_LIMIT_MAX,
        deps.config.CHAT_RATE_LIMIT_WINDOW_SEC,
      );
      if (!rl.allowed) {
        res.setHeader('Retry-After', String(rl.retryAfterSeconds));
        throw new AppError(
          429,
          `Rate limit exceeded. Maximum ${deps.config.CHAT_RATE_LIMIT_MAX} messages per ${deps.config.CHAT_RATE_LIMIT_WINDOW_SEC} seconds.`,
          'RATE_LIMITED',
          { retryAfterSeconds: rl.retryAfterSeconds },
        );
      }

      // Moderate content via AI + deterministic safety fallback
      const moderation = await deps.moderator.moderate(input.text);
      if (!moderation.allowed) {
        throw new AppError(
          422,
          moderation.reason || 'Message rejected by moderation.',
          'MODERATION_REJECTED',
          { source: moderation.source },
        );
      }

      const message = await deps.repo.createChatMessage({
        matchId,
        userId: req.user!.id,
        userName: req.user!.name,
        text: input.text,
        moderationStatus: 'approved',
      });

      await deps.eventBus.publish(matchId, {
        type: 'chat',
        matchId,
        message,
      });

      res.status(201).json({ message });
    }),
  );

  // POST /api/matches/:id/ask
  router.post(
    '/matches/:id/ask',
    asyncHandler(async (req, res) => {
      const matchId = getParamId(req);
      const input = askSchema.parse(req.body);
      const summary = await deps.simulator.getMatchSummary(matchId);
      const balls = await deps.repo.getAllBalls(matchId);
      const result = await deps.askService.answer(input.question, summary, balls);
      res.json(result);
    }),
  );

  // POST /api/matches/:id/simulate (admin only)
  router.post(
    '/matches/:id/simulate',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req, res) => {
      const matchId = getParamId(req);
      const result = await deps.simulator.simulateNextBall(matchId);
      if (!result) {
        throw new AppError(
          409,
          'Match has already completed. Reset the match to continue simulating.',
          'MATCH_COMPLETED',
        );
      }
      res.status(201).json(result);
    }),
  );

  // POST /api/matches/:id/reset (admin only helper for admin dashboard)
  router.post(
    '/matches/:id/reset',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req, res) => {
      const matchId = getParamId(req);
      const match = await deps.simulator.resetAndRestartMatch(matchId);
      res.json({ match });
    }),
  );

  return router;
}
