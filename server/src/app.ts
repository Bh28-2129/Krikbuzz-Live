import { createServer, type Server as HttpServer } from 'node:http';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { AskMatchService } from './ai/ask-match.js';
import { CommentaryService } from './ai/commentary.js';
import { GroqClient, type LlmClient } from './ai/groq-client.js';
import { ChatModerator } from './ai/moderation.js';
import { parseCorsOrigins, type AppConfig } from './config/env.js';
import { errorHandler } from './middleware/error-handler.js';
import type { AppRepository } from './repositories/interfaces.js';
import { createApiRouter } from './routes/api-routes.js';
import { AuthService } from './services/auth-service.js';
import { createEventBus, type EventBus } from './services/pubsub.js';
import { createRateLimiter, type RateLimiter } from './services/rate-limiter.js';
import { MatchSimulatorService } from './simulator/match-simulator.js';
import { attachWebSocketServer } from './sockets/ws-server.js';

export interface AppInstance {
  app: Express;
  server: HttpServer;
  repo: AppRepository;
  eventBus: EventBus;
  rateLimiter: RateLimiter;
  authService: AuthService;
  simulator: MatchSimulatorService;
  close: () => Promise<void>;
}

export interface CreateAppOptions {
  config: AppConfig;
  repo: AppRepository;
  eventBus?: EventBus;
  rateLimiter?: RateLimiter;
  llmClient?: LlmClient;
}

export async function createAppInstance(
  options: CreateAppOptions,
): Promise<AppInstance> {
  const { config, repo } = options;
  const eventBus = options.eventBus ?? createEventBus(config.REDIS_URL);
  const rateLimiter = options.rateLimiter ?? createRateLimiter(config.REDIS_URL);
  const llmClient = options.llmClient ?? new GroqClient(config);

  const authService = new AuthService(repo, config);
  const commentaryService = new CommentaryService(llmClient);
  const moderator = new ChatModerator(llmClient);
  const askService = new AskMatchService(llmClient);
  const simulator = new MatchSimulatorService(
    repo,
    eventBus,
    commentaryService,
    config,
  );

  // Ensure admin bootstrap (if configured via env) and permanent demo match exist
  await authService.bootstrapAdminFromEnv();
  await simulator.ensureDemoMatch();

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  const allowedOrigins = parseCorsOrigins(config.CORS_ORIGIN);
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin) return cb(null, true);
        if (allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
          return cb(null, true);
        }
        return cb(null, false);
      },
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '256kb' }));

  app.use(
    '/api',
    createApiRouter({
      config,
      repo,
      authService,
      simulator,
      eventBus,
      rateLimiter,
      moderator,
      askService,
    }),
  );

  // 404 handler for unknown API routes
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.', code: 'NOT_FOUND' });
  });

  app.use(errorHandler);

  const server = createServer(app);
  const wsHandle = attachWebSocketServer(
    server,
    repo,
    eventBus,
    config.DEMO_MATCH_ID,
  );

  const close = async () => {
    simulator.stop();
    await wsHandle.close();
    await new Promise<void>((resolve) => {
      if (!server.listening) return resolve();
      server.close(() => resolve());
    });
    await Promise.allSettled([eventBus.close(), rateLimiter.close(), repo.close()]);
  };

  return {
    app,
    server,
    repo,
    eventBus,
    rateLimiter,
    authService,
    simulator,
    close,
  };
}
