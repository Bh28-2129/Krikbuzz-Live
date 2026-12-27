import vercelApp, { createConfiguredInstance } from './app.js';
import { logger } from './utils/logger.js';

const isVercel = Boolean(process.env.VERCEL);

async function bootstrap() {
  const { config, instance } = await createConfiguredInstance();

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

if (!isVercel) {
  bootstrap().catch((err) => {
    console.error('Fatal startup error:', err);
    process.exit(1);
  });
}

export default vercelApp;
