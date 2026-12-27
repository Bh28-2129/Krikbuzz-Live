import { createAppInstance } from './app.js';
import { loadConfig } from './config/env.js';
import { InMemoryRepository, PrismaRepository } from './repositories/index.js';
import { logger } from './utils/logger.js';

async function waitForDatabase(repo: PrismaRepository, maxAttempts = 6): Promise<void> {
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

async function bootstrap() {
  const config = loadConfig();

  const repo = config.DATABASE_URL
    ? new PrismaRepository(config.DATABASE_URL)
    : new InMemoryRepository();

  if (repo instanceof PrismaRepository) {
    await waitForDatabase(repo);
  } else {
    logger.warn(
      'DATABASE_URL not set; running with InMemoryRepository (local preview only). Set DATABASE_URL to connect to PostgreSQL / NeonDB.',
    );
  }

  const instance = await createAppInstance({ config, repo });

  await new Promise<void>((resolve) => {
    instance.server.listen(config.PORT, () => resolve());
  });

  logger.info('Krikbuzz Live server started', {
    port: config.PORT,
    env: config.NODE_ENV,
    dbMode: config.DATABASE_URL ? 'postgres' : 'memory',
    eventBusMode: instance.eventBus.mode,
    rateLimiterMode: instance.rateLimiter.mode,
    groqConfigured: Boolean(config.GROQ_API_KEY),
    demoMatchId: config.DEMO_MATCH_ID,
  });

  await instance.simulator.start();

  const shutdown = async (signal: string) => {
    logger.info('Graceful shutdown initiated', { signal });
    try {
      await instance.close();
      process.exit(0);
    } catch (err) {
      logger.error('Error during shutdown', {
        error: err instanceof Error ? err.message : String(err),
      });
      process.exit(1);
    }
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
