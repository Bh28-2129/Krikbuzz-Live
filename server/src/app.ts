import { createServer, type Server as HttpServer } from 'node:http';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { AskMatchService } from './ai/ask-match.js';
import { CommentaryService } from './ai/commentary.js';
import { GroqClient, type LlmClient } from './ai/groq-client.js';
import { ChatModerator } from './ai/moderation.js';
import { loadConfig, parseCorsOrigins, type AppConfig } from './config/env.js';
import { errorHandler } from './middleware/error-handler.js';
import type { AppRepository } from './repositories/interfaces.js';
import { InMemoryRepository, PrismaRepository } from './repositories/index.js';
import { createApiRouter } from './routes/api-routes.js';
import { AuthService } from './services/auth-service.js';
import { createEventBus, type EventBus } from './services/pubsub.js';
import { createRateLimiter, type RateLimiter } from './services/rate-limiter.js';
import { MatchSimulatorService } from './simulator/match-simulator.js';
import { attachWebSocketServer } from './sockets/ws-server.js';
import { logger } from './utils/logger.js';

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

export async function waitForDatabase(
  repo: PrismaRepository,
  maxAttempts = 6,
): Promise<void> {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await repo.prisma.$queryRaw`SELECT 1`;
      return;
    } catch (err) {
      if (attempt === maxAttempts) {
        throw err;
      }
      const delayMs = attempt * 2000;
      logger.warn('Database not ready yet; retrying connection (Neon cold start?)', {
        attempt,
        maxAttempts,
        retryInMs: delayMs,
        error: err instanceof Error ? err.message : String(err),
      });
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}

export async function createConfiguredInstance(options?: {
  maxDbAttempts?: number;
}): Promise<{ config: AppConfig; instance: AppInstance }> {
  const config = loadConfig();

  const repo = config.DATABASE_URL
    ? new PrismaRepository(config.DATABASE_URL)
    : new InMemoryRepository();

  if (repo instanceof PrismaRepository) {
    await waitForDatabase(repo, options?.maxDbAttempts ?? 6);
  } else {
    logger.warn(
      'DATABASE_URL not set; running with InMemoryRepository (local preview only). Set DATABASE_URL to connect to PostgreSQL / NeonDB.',
    );
  }

  const instance = await createAppInstance({ config, repo });
  return { config, instance };
}

let serverlessInstancePromise: Promise<AppInstance> | null = null;

function getServerlessInstance(): Promise<AppInstance> {
  if (!serverlessInstancePromise) {
    serverlessInstancePromise = createConfiguredInstance({ maxDbAttempts: 3 })
      .then(({ instance }) => instance)
      .catch((err) => {
        serverlessInstancePromise = null;
        throw err;
      });
  }
  return serverlessInstancePromise;
}

const vercelApp = express();
vercelApp.disable('x-powered-by');
vercelApp.use((req, res, next) => {
  void getServerlessInstance()
    .then((instance) => {
      instance.app(req, res, next);
    })
    .catch((err) => {
      logger.error('Failed to initialize server for serverless request', {
        error: err instanceof Error ? err.message : String(err),
      });
      if (!res.headersSent) {
        res.status(500).json({
          error: 'Server initialization failed.',
          code: 'INIT_FAILED',
        });
      }
    });
});

export default vercelApp;
